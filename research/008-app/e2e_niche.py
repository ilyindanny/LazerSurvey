# Ниша автора (Объект 3, 2026-12-27): балка вдоль фронта, правая стена косая по замерам, вертикали в углах. Вид сверху:
# от вертикали под балкой — ответная во всю высоту высокой стены (109); вертикаль, разошедшаяся по замерам, берётся
# целиком; цель — стоящая вертикаль — она и ответная; косая (погнутая) стена — цель.
import json, os, sys
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
INSTALL = open(os.path.join(HERE, 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
TEXT = open(os.path.join(HERE, 'niche.json')).read()
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    V = lambda n: S(f"window.__v('{n}')")
    def center(q, s): S(f"(() => {{ const a = window.__app; a.cam.s = {s}; const B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = a.cam.px - a.cam.s*d(q, B.r); a.cam.cy = a.cam.py + a.cam.s*d(q, B.u); a.render(); }})()")
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    def load(s=0.6):
        S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); S(INSTALL)
        S(f"window.__app.openFile({json.dumps(TEXT)})"); pg.wait_for_timeout(500); S(INSTALL)
        S("window.__app.show('top'); window.__app.finishAnim()"); center([600, 250, 0], s)
    def vcol(src, q, ax=1):
        n0 = S("window.__app.sc.vcols.size"); S(f"window.__app.setTool('vector', {ax})")
        x, y = at(V(src)); pg.mouse.click(x, y); started = S("window.__app.chain && window.__app.chain.col")
        x, y = at(q); pg.mouse.click(x, y)
        c = S("(() => { const k = [...window.__app.sel].find(k => k.startsWith('c:')); return k ? k.slice(2) : null; })()")
        return started, S("window.__app.sc.vcols.size") > n0, c
    zs = lambda c: [round(V(n)[2]) for n in S(f"window.__app.sc.cols.get('{c}').pts")]

    # от вертикали в углу под балкой (0, 600, 850) — в высокую левую стену: ответная от пола до её верха
    load(); st, made, c = vcol('n1966', [0, 250, 0], 0)
    check(st == 'c2012' and made and c and zs(c) == [0, 600, 850, 1000], f'ответная — во всю высоту стены: {zs(c) if c else None}')
    top = S(f"window.__app.sc.cols.get('{c}').pts.slice(-1)[0]") if c else ''
    check(S(f"window.__app.sc.requested('{top}', 0)") and not S(f"window.__app.sc.meas.some(m => m.to === '{top}')"), 'верх без пары — ждёт оси, свой замер')
    # вертикаль, разошедшаяся по замерам (1010, 1001, 1000), крупно сверху — берётся целиком у любой её точки
    load(1.5)
    for n in ['n1975', 'n2014', 'n1989']:
        center(V(n), 1.5); S("window.__app.setTool(null); window.__app.setTool('vector', 0)"); x, y = at(V(n)); pg.mouse.click(x, y)
        check(S("window.__app.chain && window.__app.chain.col") == 'c2019', f'крупно сверху у {n} — вся вертикаль')
        pg.keyboard.press('Escape')
    # цель — стоящая вертикаль: ответная — она, вторая не появляется, точки не двоятся
    load(); n0 = S("window.__app.sc.cols.size"); st, made, c = vcol('n1966', [1010, 0, 0])
    ps = [tuple(round(x) for x in V(n)) for n in S("window.__app.sc.cols.get('c2019').pts")]
    check(made and c == 'c2019' and S("window.__app.sc.cols.size") == n0 and len(ps) == len(set(ps)), f'в стоящую вертикаль — она ответная, без двойников: {c}, {ps}')
    # косая стена (погнута замерами) — цель
    load(); st, made, c = vcol('n1966', [1105, 231, 0])
    check(made and c and zs(c)[0] == 0 and zs(c)[-1] == 1000, f'в косую стену — встала: {zs(c) if c else S("window.__app.notice")}')
    check(not errors, f'без ошибок на странице: {errors[:2]}')
    b.close()
print(f'{sum(ok)} из {len(ok)}')
