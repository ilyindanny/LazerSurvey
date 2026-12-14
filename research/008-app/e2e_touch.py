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
    pg.evaluate("() => { window.__app.turnMs = 0; window.__scr = (q) => { const a = window.__app; const B = a.B(); const c = a.cam; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; return [c.cx + c.s*d(q,B.r), c.cy - c.s*d(q,B.u)]; }; }")
    check(pg.evaluate("document.querySelector('meta[name=viewport]').content").startswith('width=1180'), 'на телефоне — раскладка планшета')
    pg.tap('button[data-tool="line"]')
    n0 = pg.evaluate("window.__app.sc.lines.size")
    for q in [[0, 0, 0], [1000, 0, 0], [1000, -1000, 0]]:
        x, y = pg.evaluate(f"window.__scr({q})"); pg.touchscreen.tap(x, y)
    check(pg.evaluate("window.__app.sc.lines.size") == n0 + 2, 'касания ставят две линии')
    pg.screenshot(path=f'{OUT}/app_phone.png')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
