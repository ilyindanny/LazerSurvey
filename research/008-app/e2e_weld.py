"""Одна точка на одно место и честная выгрузка (после «зеркального DXF»). Сервер разработки на 5173, затем
python3 e2e_weld.py [папка]. Стена 2900, поверх линия на 2400 (высота концов замерена); стену опускают до 2400 — её верх
ложится на концы линии."""
import sys, json, re
from playwright.sync_api import sync_playwright
def focus(pg, key, sel, prefix=False, how='click'):
    """Поле в фокусе с выделенным числом — набор и так заменит его (курсор виден всегда, 121); касание поставило бы курсор у цифр."""
    k = pg.evaluate('window.__app.edit.key') or ''
    if (k.startswith(key) if prefix else k == key) and pg.evaluate('window.__app.edit.sel || window.__app.edit.input === ""'): return
    getattr(pg, how)(sel)
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
INSTALL = open(__file__.replace('e2e_weld.py', 'e2e_lines.py')).read().split('INSTALL = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900})
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    S = lambda js: pg.evaluate(js)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("localStorage.clear(); indexedDB.deleteDatabase('laser-survey-app')"); pg.reload(); pg.wait_for_function('window.__app'); pg.evaluate(INSTALL)
    at = lambda q: S(f"window.__scr({json.dumps(q)})")
    def click(q): x, y = at(q); pg.mouse.click(x, y)
    def center(q): S(f"(() => {{ const a = window.__app, B = a.B(), q = {json.dumps(q)}; const d = (v, w) => v[0]*w[0]+v[1]*w[1]+v[2]*w[2]; a.cam.cx = 500 - a.cam.s*d(q, B.r); a.cam.cy = 450 + a.cam.s*d(q, B.u); a.cam.fd = d(q, B.f); a.render(); }})()")
    twins = lambda: S("(() => { const ks = [...window.__app.sc.nodes.values()].map(n => n.p.map(v => Math.round(v * 10)).join()); return ks.length - new Set(ks).size; })()")

    # стена 2900 по фронту
    pg.click('button[data-tool="wall"]'); focus(pg, 'wallh', 'button.fld[data-key="wallh"]', False, 'click'); pg.keyboard.type('2900'); pg.keyboard.press('Enter')
    center([500, 0, 0]); click([0, 0, 0]); click([1000, 0, 0]); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    wf = S("window.__app.z.walls[0].faces[0]")
    # спереди — линия на 2400 там, где рёбра стены, но не на них (поставлена числами, не прилипанием: нарисованная
    # прилипла бы к рёбрам и держалась бы за них — 064)
    S("window.__app.sel.clear(); window.__app.show('front')"); center([500, 0, 1500])
    S("""(() => { const a = window.__app, f = a.frame(), V = (p) => [0,1,2].map(k => f.origin[k] + p[0]*f.x[k] + p[1]*f.y[k] + p[2]*f.z[k]);
      a.change(() => { const p = V([0, 0, 2400]), q = V([1000, 0, 2400]); const n1 = a.sc.newId('n'), n2 = a.sc.newId('n');
        a.sc.nodes.set(n1, { id: n1, p }); a.sc.nodes.set(n2, { id: n2, p: q }); a.sc.line(n1, n2);
        a.sc.coord(n1, 2, p[2]); a.sc.coord(n2, 2, q[2]); }); })()""")   # высоту концов держит число: нарисованное на стене без чисел едет со стеной (089)
    n0 = S("window.__app.sc.nodes.size"); l0 = S("window.__app.sc.lines.size")
    # выбрать стену и опустить до 2400
    S(f"window.__app.sel = new Set(['f:{wf}']); window.__app.render()")
    wk = f'wall:{S("window.__app.z.walls[0].id")}'; focus(pg, wk, f'button.fld[data-key="{wk}"]'); pg.keyboard.type('2400'); pg.keyboard.press('Enter')
    check(twins() == 0, 'верх стены лёг на концы линии — двух точек в одном месте нет')
    # итог: стена 2400 — четыре угла и четыре ребра, верх лёг на линию; концы линии лежали на рёбрах стены — рёбра их
    # знали сразу (106), поэтому считаем итог, а не разницу
    check(S("window.__app.sc.nodes.size") == 4 and S("window.__app.sc.lines.size") == 4, f'итог — четыре угла и четыре ребра, двойников нет: {S("window.__app.sc.nodes.size")}, {S("window.__app.sc.lines.size")}')
    pg.keyboard.press('Meta+z'); check(S("window.__app.sc.nodes.size") == n0, 'отмена — как было')
    pg.keyboard.press('Meta+Shift+z')

    # неплоская грань: угол стены отходит на 3 мм — видно в меню
    S(f"""(() => {{ const a = window.__app, sc = a.sc, f = sc.faces.get('{wf}'); a.change(() => {{ const id = f.loop[2], p = sc.p(id); sc.moveNode(id, [p[0] + 3, p[1], p[2]]); }}); a.sel = new Set(['f:{wf}']); a.render(); }})()""")
    hdr = S("document.querySelector('.hdr .lbl')?.textContent || ''")
    check('не плоская' in hdr and '3' in hdr, f'грань не плоская — в меню видно, на сколько: «{hdr}»')
    pg.screenshot(path=f'{OUT}/w_bent.png')

    # DXF: оси без зеркала, каждая грань — один объект
    with pg.expect_download() as d: pg.click('button[data-act="dxf"]')
    txt = open(d.value.path()).read()
    check(txt.count('\n0\nPOLYLINE\n') + txt.count('\n0\n3DFACE\n') == S("window.__app.sc.faces.size"), 'DXF: каждая грань — один объект')
    check(not errors, f'ошибок нет {errors}')
    b.close()
print(f"\n{sum(ok)} из {len(ok)}"); sys.exit(0 if all(ok) else 1)
