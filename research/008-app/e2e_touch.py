"""Этап 1: телефон (касания). Страница в раскладке планшета, касания ставят линию и выделяют."""
import sys
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(**p.devices['iPhone 13'])
    # эмулятор сообщает одну точку касания; настоящий iPhone — пять
    ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
    pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    pg.evaluate("() => { window.__app.turnMs = 0; window.__scr = (q) => window.__app.screenOf(q); }")
    check(pg.evaluate("document.querySelector('meta[name=viewport]').content").startswith('width=1180'), 'на телефоне — раскладка планшета')
    pg.tap('button[data-tool="line"]')
    n0 = pg.evaluate("window.__app.sc.lines.size")
    for q in [[0, 0, 0], [1000, 0, 0], [1000, -1000, 0]]:
        x, y = pg.evaluate(f"window.__scr({q})"); pg.touchscreen.tap(x, y)
    check(pg.evaluate("window.__app.sc.lines.size") == n0 + 2, 'касания ставят две линии')
    pg.tap('button[data-act="finish"]')
    k = pg.evaluate("Math.min(1, Math.min(screen.width, screen.height) / document.documentElement.clientWidth)")
    x, y = pg.evaluate("window.__scr([500, 0, 0])"); pg.touchscreen.tap(x, y - 8 / k)        # палец на 8 пунктов мимо линии (выше: под линией у нуля — корпус лазера)
    check(pg.evaluate("[...window.__app.sel][0] || ''").startswith('l:'), f'пальцем линия берётся и чуть мимо (раскладка уменьшена в {1 / k:.1f} раза)')
    pg.tap('button[data-tool="line"]'); x, y = pg.evaluate("window.__scr([-1500, -500, 0])"); pg.touchscreen.tap(x, y)
    check(pg.evaluate("!!window.__app.chain && !window.__app.chain.node"), 'первое касание линии — начало цепочки (на экране кольцо)')
    pg.screenshot(path=f'{OUT}/app_phone_start.png')
    pg.screenshot(path=f'{OUT}/app_phone.png')
    # поворот: середина экрана остаётся над тем же местом чертежа
    mid = lambda: pg.evaluate("(() => { const a = window.__app, B = a.B(), c = a.cam, x = a.w / 2, y = a.h / 2; const u = (x - c.cx) / c.s, v = (c.cy - y) / c.s; return [0,1,2].map(k => Math.round(u * B.r[k] + v * B.u[k])); })()")
    m0 = mid(); pg.set_viewport_size(p.devices['iPhone 13 landscape']['viewport']); pg.wait_for_timeout(200)
    check(mid() == m0, f'повернул — середина экрана над тем же местом чертежа: {m0} → {mid()}')
    # низкий экран: меню не влезает — листается, низ меню достижим
    pg.set_viewport_size({'width': 844, 'height': 250}); pg.wait_for_timeout(200)
    sc = pg.evaluate("(() => { const m = document.getElementById('menu'); m.scrollTop = 1e6; const b = document.getElementById('bottom').getBoundingClientRect(), r = m.getBoundingClientRect(); return { over: m.scrollHeight > m.clientHeight, seen: b.bottom <= r.bottom + 1 }; })()")
    check(sc['over'] and sc['seen'], f'меню не влезло по высоте — листается, «Удалить / Отменить» достижимы: {sc}')
    pr = pg.evaluate("(() => { const a = window.__app; a.sel = new Set([...a.sc.lines.keys()].map(id => 'l:' + id)); a.render(); const els = [document.getElementById('props'), ...document.querySelectorAll('#menu .card, #menu .vrow')]; return { all: els.length, squeezed: els.filter(e => e.getBoundingClientRect().height + 1 < e.scrollHeight).length }; })()")
    check(pr['squeezed'] == 0, f'поля и кнопки выбранного не сжимаются в ноль — их видно при прокрутке: {pr}')
    # область чертежа поменялась без события окна (так бывает на экране «Домой» после поворота) — холст подстроился
    pg.evaluate("document.getElementById('app').style.bottom = '120px'"); pg.wait_for_timeout(200)
    fitc = pg.evaluate("(() => { const a = window.__app, r = a.root.getBoundingClientRect(); return { h: a.h, rh: r.height, ch: a.canvas.height, dpr: devicePixelRatio }; })()")
    check(abs(fitc['h'] - fitc['rh']) < 0.5 and abs(fitc['ch'] - round(fitc['rh'] * fitc['dpr'])) <= 1, f'область стала ниже — холст того же размера, точки под пальцем: {fitc}')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
