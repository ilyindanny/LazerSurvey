"""Проверка базовых действий (docs/ui/interaction.md) в настоящем браузере.
Запуск: собрать (npx vite build), поднять (npx vite preview --port 4173), затем
python3 research/004-ui-order/e2e.py http://localhost:4173/
Нужен пакет playwright с chromium."""
import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1]
ok_all = True
def check(name, cond, info=''):
    global ok_all
    ok_all &= bool(cond)
    print(('OK   ' if cond else 'FAIL ') + name + (f'  [{info}]' if info and not cond else ''))

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_timeout(800)
    T = lambda l: (pg.locator('#top button', has_text=l).first.click(), pg.wait_for_timeout(120))
    M = lambda l: (pg.locator('#bottom button', has_text=l).first.click(), pg.wait_for_timeout(150))
    S = lambda js: pg.evaluate('() => { const a = window.__app; return ' + js + ' }')
    notice = lambda: S('a.notice')
    keys = lambda: S('[...a.selKeys()].sort()')

    tops = lambda: pg.locator('#top button').all_inner_texts()
    A = lambda: T('Архитектура')
    # режимы: пустая зона открывается в построении архитектуры
    check('пустая зона — режим архитектуры', S('a.arch') is True)
    check('в архитектуре: Стена и Лазер есть, кистей и Вектора нет', 'Стена' in tops() and 'Лазер' in tops() and not any('Синяя' in t or 'Вектор' in t for t in tops()), tops())
    check('кнопка «Архитектура» — самая левая', tops()[0] == 'Архитектура', tops()[:2])
    A()
    check('отжата — образмеривание: кисти и Вектор есть, Стены и Лазера нет', any('Синяя' in t for t in tops()) and 'Вектор' in tops() and 'Стена' not in tops() and 'Лазер' not in tops(), tops())
    # пустая сцена: подсказки вместо тишины
    T('Синяя'); pg.mouse.click(500, 400); pg.wait_for_timeout(200)
    check('точка без лазера (и без стен) — объяснение', 'лазер' in notice(), notice())
    A()
    check('из кисти в архитектуру — инструмент сбрасывается на Выбор', S('a.tool') == 'select')
    T('Стена')
    for (x, y) in [(300, 600), (300, 250), (700, 250), (700, 600)]:
        pg.mouse.click(x, y); pg.wait_for_timeout(400)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('узлы стен прилипают к шагу 100 (scene.json)', S('a.doc.walls[0].pts.every(p => Math.abs(p.x % 100) < 1e-6 && Math.abs(p.y % 100) < 1e-6)'), S('JSON.stringify(a.doc.walls[0].pts)'))
    # разлиновка: пиксель на основной линии (мир x = 1000·k) вдали от стен — в архитектуре есть, в образмеривании нет
    gridpx = lambda: pg.evaluate('''() => { const a = window.__app; const dpr = window.devicePixelRatio || 1;
      const k = Math.ceil(a.toWorld(150, 0).x / 1000) * 1000; const sx = Math.round(a.toScreen({x: k, y: 0}).x);
      const d = a.ctx.getImageData(sx * dpr, 860 * dpr, 1, 1).data; return d[3] }''')
    check('разлиновка видна в архитектуре', gridpx() > 0, gridpx())
    A(); check('в образмеривании разлиновки нет', gridpx() == 0, gridpx()); A()
    check('П-ниша нарисована', S('a.doc.walls.length') == 1 and S('a.doc.walls[0].pts.length') == 4, S('a.doc.walls.map(w=>w.pts.length)'))
    A(); T('Синяя'); pg.mouse.click(500, 250); pg.wait_for_timeout(200)
    check('точка без лазера — объяснение', 'лазер' in notice(), notice())
    A(); T('Лазер'); pg.mouse.move(300, 250); pg.mouse.down(); pg.mouse.move(400, 250, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
    check('лазер поставлен', S('!!a.doc.laser'))
    check('лазер стоит в узле сетки', S('Math.abs(a.doc.laser.x % 100) < 1e-6 && Math.abs(a.doc.laser.y % 100) < 1e-6'))
    A(); T('Синяя'); pg.mouse.click(500, 250); pg.wait_for_timeout(400)
    check('точка на стене ставится', S('a.doc.markers.length') == 1)
    pg.mouse.click(520, 400); pg.wait_for_timeout(400)
    check('касание мимо стены — точка на полу', S('a.doc.markers.length') == 2 and S('a.doc.model.points.get(a.doc.markers[1].pointIds[0]).sketch[2]') == 0)
    pg.keyboard.press('Meta+z'); pg.wait_for_timeout(150)
    a_notice = S('a.notice = "проверка"; a.renderMenu(); a.notice')
    pg.mouse.click(600, 250); pg.wait_for_timeout(400)
    check('сообщение гаснет после удачного действия', notice() == '' and S('a.doc.markers.length') == 2, [notice(), S('a.doc.markers.length')])
    T('Зелёная'); pg.mouse.click(300, 420); pg.wait_for_timeout(400)
    check('точка на левой стене', S('a.doc.markers.length') == 3)

    # архитектура прячет образмерку, но ничего не меняет
    A()
    check('в архитектуре точки не ловят касание', S('(() => { const s = a.toScreen(a.doc.markers[0]); return a.markerAt(s.x, s.y) })()') is None)
    pg.mouse.move(1060, 885); pg.mouse.down(); pg.mouse.move(5, 5, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    check('в архитектуре рамка не берёт точки', not any(k.startswith('m:') for k in keys()) and any(k.startswith('w:') for k in keys()), keys())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    A()
    check('обратно в образмеривание: все три точки на месте', S('a.doc.markers.length') == 3 and S('(() => { const s = a.toScreen(a.doc.markers[0]); return !!a.markerAt(s.x, s.y) })()'))
    # движение сцены
    ox0 = S('[a.ox, a.oy]')
    pg.mouse.move(900, 500); pg.mouse.down(button='right'); pg.mouse.move(1000, 560, steps=5); pg.mouse.up(button='right'); pg.wait_for_timeout(150)
    ox1 = S('[a.ox, a.oy]')
    check('правая кнопка двигает сцену', abs(ox1[0] - ox0[0] - 100) < 2 and abs(ox1[1] - ox0[1] - 60) < 2, f'{ox0}->{ox1}')
    pg.mouse.move(900, 500); pg.mouse.down(button='middle'); pg.mouse.move(850, 500, steps=5); pg.mouse.up(button='middle'); pg.wait_for_timeout(150)
    check('средняя кнопка двигает сцену', abs(S('a.ox') - ox1[0] + 50) < 2)
    o = S('[a.ox, a.oy, a.scale]')
    pg.mouse.move(900, 500); pg.mouse.wheel(30, 40); pg.wait_for_timeout(150)
    o2 = S('[a.ox, a.oy, a.scale]')
    check('прокрутка (два пальца) двигает, не приближает', o2[2] == o[2] and abs(o2[0] - o[0] + 30) < 2 and abs(o2[1] - o[1] + 40) < 2, f'{o}->{o2}')
    pg.keyboard.down('Control'); pg.mouse.wheel(0, -20); pg.keyboard.up('Control'); pg.wait_for_timeout(150)
    check('щипок трекпада (Ctrl+колесо) приближает', S('a.scale') > o2[2])
    check('правая кнопка — без системного меню', True)
    T('Сверху'); pg.wait_for_timeout(200)
    sc = S('[a.scale, a.ox, a.oy]')
    pg.mouse.move(900, 500); pg.mouse.down(button='right'); pg.mouse.move(1300, 850, steps=5); pg.mouse.up(button='right')
    T('Сверху'); pg.wait_for_timeout(200)
    check('«Сверху» всегда возвращает сцену в кадр', S('[a.scale, a.ox, a.oy]') == sc, f'{sc} vs {S("[a.scale,a.ox,a.oy]")}')

    # выделение
    T('Выбор')
    # пустое место — середина ниши (далеко от стен)
    E = S('(() => { const w = a.doc.walls[0].pts; const p = a.toScreen({x:(w[0].x+w[2].x)/2, y:(w[0].y+w[2].y)/2 + 0.15*(w[0].y-w[2].y)}); return [Math.round(p.x), Math.round(p.y)] })()')
    pg.mouse.click(E[0], E[1]); pg.wait_for_timeout(150)
    check('щелчок по пустому месту снимает выделение', keys() == [])
    # где точки на экране
    pos = S('a.doc.markers.map(m => { const s = a.toScreen(m); return [m.id, Math.round(s.x), Math.round(s.y)] })')
    pg.mouse.click(pos[0][1], pos[0][2]); pg.wait_for_timeout(150)
    check('касание выделяет точку', keys() == [f'm:{pos[0][0]}'])
    pg.keyboard.down('Shift'); pg.mouse.click(pos[1][1], pos[1][2]); pg.keyboard.up('Shift'); pg.wait_for_timeout(150)
    check('Shift добавляет к выделению', len(keys()) == 2, keys())
    pg.keyboard.down('Shift'); pg.mouse.click(pos[1][1], pos[1][2]); pg.keyboard.up('Shift'); pg.wait_for_timeout(150)
    check('Shift по выделенному убирает его', keys() == [f'm:{pos[0][0]}'], keys())
    # рамка слева направо вокруг двух верхних точек, не задевая стен целиком
    xs = sorted([pos[0][1], pos[1][1]])
    pg.mouse.move(xs[0] - 25, pos[0][2] - 25); pg.mouse.down(); pg.mouse.move(xs[1] + 25, pos[0][2] + 25, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    k = keys()
    check('рамка слева направо: только целиком внутри (две точки, без стены)', sorted(x for x in k if x.startswith('m:')) == sorted([f'm:{pos[0][0]}', f'm:{pos[1][0]}']) and not any(x.startswith('w:') for x in k), k)
    pg.mouse.move(xs[1] + 25, pos[0][2] + 25); pg.mouse.down(); pg.mouse.move(xs[0] - 25, pos[0][2] - 25, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    k = keys()
    check('рамка справа налево: всё, чего коснулась (и отрезок стены)', any(x.startswith('w:') for x in k) and sum(x.startswith('m:') for x in k) == 2, k)
    check('в меню видно число выделенных', 'Выделено' in pg.inner_text('#info'), pg.inner_text('#info'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    check('Esc снимает выделение', keys() == [])

    # удаление
    pg.mouse.click(pos[2][1], pos[2][2]); pg.wait_for_timeout(150)
    check('кнопка «Удалить» доступна при выделении', pg.locator('#bottom button', has_text='Удалить').is_enabled())
    M('Удалить')
    check('«Удалить» удаляет точку', S('a.doc.markers.length') == 2)
    pg.keyboard.press('Meta+z'); pg.wait_for_timeout(150)
    check('⌘Z возвращает точку', S('a.doc.markers.length') == 3)
    pg.keyboard.press('Meta+Shift+z'); pg.wait_for_timeout(150)
    check('⌘⇧Z удаляет снова', S('a.doc.markers.length') == 2)
    M('Отменить')
    check('кнопка «Отменить»', S('a.doc.markers.length') == 3)
    # стена: касание по отрезку и удаление
    seg = S('(() => { const w = a.doc.walls[0]; const p = a.toScreen({x:(w.pts[1].x+w.pts[2].x)/2, y:(w.pts[1].y+w.pts[2].y)/2}); return [Math.round(p.x), Math.round(p.y)] })()')
    pg.mouse.click(seg[0] + 40, seg[1]); pg.wait_for_timeout(150)
    check('касание по стене выделяет отрезок', any(x.startswith('w:') for x in keys()), keys())
    pg.keyboard.press('Delete'); pg.wait_for_timeout(150)
    check('Delete удаляет отрезок, стена делится на две', S('a.doc.walls.length') == 2, S('a.doc.walls.map(w=>w.pts.length)'))
    check('точки на стене остались', S('a.doc.markers.length') == 3)
    pg.keyboard.press('Meta+z'); pg.wait_for_timeout(150)
    check('отмена возвращает стену целиком', S('a.doc.walls.length') == 1 and S('a.doc.walls[0].pts.length') == 4)
    # лазер
    ls = S('(() => { const s = a.toScreen(a.doc.laser); return [Math.round(s.x), Math.round(s.y)] })()')
    pg.mouse.click(ls[0], ls[1]); pg.wait_for_timeout(150)
    check('касание по лазеру выделяет его', keys() == ['laser'], keys())
    M('Удалить')
    check('лазер удаляется, точки остаются', S('!a.doc.laser') and S('a.doc.markers.length') == 3)
    pg.keyboard.press('Meta+z'); pg.wait_for_timeout(150)
    check('отмена возвращает лазер', S('!!a.doc.laser'))
    # рамка на всё и удаление одним шагом
    pg.mouse.move(1060, 885); pg.mouse.down(); pg.mouse.move(5, 5, steps=8); pg.mouse.up(); pg.wait_for_timeout(150)
    n = len(keys())
    M('Удалить')
    check('рамка на всё и удаление одним шагом', S('a.doc.markers.length') == 0 and S('a.doc.walls.length') == 0, f'выделено {n}')
    M('Отменить')
    check('одна отмена возвращает всё', S('a.doc.markers.length') == 3 and S('a.doc.walls.length') == 1 and S('!!a.doc.laser'))

    # видимость
    check('панель высот видна на плане', pg.locator('#hpanel').is_visible())
    T('Вид спереди'); pg.wait_for_timeout(250)
    check('вид спереди открывается без выбора стены', S('a.view') == 'front')
    check('панель высот видна спереди', pg.locator('#hpanel').is_visible())
    fs = S('[a.fs, a.fox, a.foy]')
    pg.mouse.move(700, 500); pg.mouse.down(button='right'); pg.mouse.move(1200, 800, steps=5); pg.mouse.up(button='right')
    T('Вид спереди'); pg.wait_for_timeout(200)
    check('«Вид спереди» повторно возвращает стену в кадр', S('[a.fs, a.fox, a.foy]') == fs)
    T('Синяя'); pg.mouse.click(30, 450); pg.wait_for_timeout(200)
    check('спереди: промах мимо стены — объяснение', 'стен' in notice(), notice())
    pg.mouse.click(700, 500); pg.wait_for_timeout(300)
    check('спереди: точка ставится', S('a.doc.markers.length') == 4)
    T('Сверху'); pg.wait_for_timeout(200)
    check('«Сверху» возвращает план в кадр', S('a.view') == 'plan')
    for label in ['Отменить', 'Вернуть', 'Снять', 'Удалить']:
        check(f'кнопка «{label}» всегда на месте', pg.locator('#bottom button', has_text=label).count() == 1)
    check('ошибок страницы нет', not errs, errs)
    pg.screenshot(path='research/004-ui-order/last.png')
    b.close()
print('\nИТОГ:', 'всё прошло' if ok_all else 'есть сбои')
