"""«Затянуть» — только плоские ячейки (решение 049). Сервер разработки на 5173, затем python3 e2e_fill.py [папка].
Сценарий автора: полка 2000 × 500 и бортик 300 — контур по сгибу, сгиб проведён линией."""
import sys, json
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_fill.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
BUILD = """(fold) => { const a = window.__app, sc = a.sc; let ids = {};
  a.change(() => { const f = a.frame(), V = (p) => { const r = [0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]); return sc.node(r); };
    const A = V([0,0,0]), B = V([2000,0,0]), C = V([2000,500,0]), D = V([0,500,0]), E = V([0,500,300]), F = V([2000,500,300]);
    ids.contour = [sc.line(A,B), sc.line(B,C), sc.line(C,F), sc.line(F,E), sc.line(E,D), sc.line(D,A)];
    if (fold) ids.fold = sc.line(C, D); });
  a.go3d(); Object.assign(a.cam, { yaw: 0.6, pitch: 0.5 }); a.sel = new Set(ids.contour.map(l => 'l:' + l)); a.render(); return ids; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js, arg=None: pg.evaluate(js, arg)
    def fresh():
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    fresh()
    ids = S(BUILD, True)
    btn = S("document.querySelector('button[data-act=fill]')?.textContent || ''")
    check(btn == 'Затянуть в грани: 2', f'контур по сгибу, сгиб проведён — кнопка на две грани: «{btn}»')
    pg.click('button[data-act=fill]')
    fs = S("[...window.__app.sc.faces.values()].map(f => f.loop.length)")
    check(fs == [4, 4], f'две плоские грани по четыре угла: {fs}')
    check(S("[...window.__app.sel].filter(k => k.startsWith('f:')).length") == 2, 'обе выбраны')
    pg.screenshot(path=f'{OUT}/fill_two.png')
    pg.keyboard.press('Meta+z'); check(S("window.__app.sc.faces.size") == 0, 'отмена — одним шагом')

    fresh(); S(BUILD, False)
    m = S("[...document.querySelectorAll('#props .m')].map(e => e.textContent).join(' | ')")
    check(not S("document.querySelector('button[data-act=fill]')") and 'не в одной плоскости' in m, f'без сгиба — не затягивается, сказано почему: «{m}»')

    # старый чертёж с неплоской гранью: видна и выбирается с обеих сторон
    S("""(() => { const a = window.__app, sc = a.sc; a.change(() => { const ls = [...sc.lines.values()]; const loop = []; let cur = ls[0].a;
      const used = new Set(); for (;;) { loop.push(cur); const l = ls.find(l => !used.has(l.id) && (l.a === cur || l.b === cur)); if (!l) break; used.add(l.id); cur = l.a === cur ? l.b : l.a; if (cur === loop[0]) break; }
      sc.face(loop); }); a.sel.clear(); a.render(); })()""")
    picked = []
    for yaw in [0.6, 0.6 + 3.14159]:
        S(f"(() => {{ const a = window.__app, q = [1000, 250, 0]; Object.assign(a.cam, {{ yaw: {yaw}, pitch: 0.5, s: 0.25 }}); const B = a.B(); const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
        x, y = S("window.__scr([1000, 250, 0])")
        hit = S(f"window.__app.pickAt({x}, {y})"); picked.append(hit and hit['kind'])
        pg.screenshot(path=f'{OUT}/fill_bent_{len(picked)}.png')
    check(picked == ['face', 'face'], f'неплоская грань выбирается с обеих сторон: {picked}')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
