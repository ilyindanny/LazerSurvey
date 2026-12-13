"""Подписи и кружки ячеек (решение 034): подпись одним словом — «поле» или «вектор», у координаты подписи нет;
кружок: поле — залит серым; ждёт ввода (координата или вектор) — пустой яркий; введено — залит ярко."""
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
    pg.evaluate('''() => { const a = window.__app; a.mutate(() => {
      a.doc.addWall([{x:0,y:1500},{x:0,y:0},{x:2400,y:0},{x:2400,y:1500}]);
      a.doc.setLaser({x:1200,y:700,theta:0});
      a.doc.addPointMarker({x:0,y:700}, 'blue'); });
      a.setArch(false); a.fitPlan(); a.refresh(); }''')
    src = S('a.doc.markers[0].id')
    # вектор от точки к правой стене: цель без запросов, ось вектора ждёт длину
    pg.evaluate(f'() => {{ const a = window.__app; a.mutate(() => a.doc.addVectorFrom("{src}", {{at:{{x:2400,y:700}}}}, "b", 1)); }}')
    tgt = S('a.doc.markers[1].id')
    def cell(mid, axis):
        pg.evaluate(f'() => {{ const a = window.__app; a.clearSel(); a.selectMarker("{mid}"); a.focus = null; a.refresh(); }}'); pg.wait_for_timeout(80)
        return pg.evaluate(f'''() => {{
          const w = document.querySelector('#props .rq.{axis}').closest('.pwrap');
          const i = w.querySelector('.rq i'); const cs = getComputedStyle(i);
          const rq = w.querySelector('.rq');
          return {{ dot: ['fill','wait','field'].find(c => rq.classList.contains(c)), tag: w.querySelector('.tag').textContent.trim(),
                   link: w.querySelector('.tag').classList.contains('link'), bg: cs.backgroundColor, border: cs.borderTopColor, op: cs.opacity }}; }}''')
    muted = pg.evaluate('() => getComputedStyle(document.documentElement).getPropertyValue("--textMuted").trim()')
    c = cell(src, 'b')
    check('координата ждёт ввода: кружок пустой яркий, подписи нет', c['dot'] == 'wait' and c['tag'] == '' and c['bg'] in ('rgba(0, 0, 0, 0)', 'transparent') and c['op'] == '1', c)
    c = cell(src, 'g')
    check('поле: кружок залит серым, подпись «поле»', c['dot'] == 'field' and c['tag'] == 'поле' and c['bg'] == c['border'] and c['bg'] not in ('rgba(0, 0, 0, 0)',), c)
    c = cell(tgt, 'b')
    check('вектор ждёт длину: кружок пустой яркий, подпись «вектор» — ссылка', c['dot'] == 'wait' and c['tag'] == 'вектор' and c['link'] and c['op'] == '1', c)
    c = cell(tgt, 'g')
    check('прямой вектор задаёт и поперечную ось цели — тоже «вектор», ждёт (источник по ней не мерен)', c['dot'] == 'wait' and c['tag'] == 'вектор', c)
    c = cell(tgt, 'h')
    check('высота цели — поле', c['dot'] == 'field' and c['tag'] == 'поле', c)
    # ввод: координата и длина вектора
    pg.evaluate(f'''() => {{ const a = window.__app; const pid = a.doc.markers[0].pointIds[0];
      a.mutate(() => a.doc.setCell({{point: pid, axis: 'b'}}, 400));
      const v = [...a.doc.model.vectors.values()][0]; a.mutate(() => a.doc.model.setVectorLength(v.id, 1500)); }}''')
    c = cell(src, 'b')
    check('координата введена: кружок залит ярко, подписи нет', c['dot'] == 'fill' and c['tag'] == '' and c['bg'] == c['border'], c)
    c = cell(tgt, 'b')
    check('вектор с длиной: кружок залит ярко, подпись «вектор»', c['dot'] == 'fill' and c['tag'] == 'вектор', c)
    text = pg.inner_text('#props')
    check('старых подписей нет', not any(w in text for w in ['ждёт', 'своё', 'по вектору', 'поперёк']), text[:200])
    pg.evaluate(f'() => {{ const a = window.__app; a.clearSel(); a.selectMarker("{src}"); a.focus = null; a.refresh(); }}'); pg.wait_for_timeout(80)
    box = pg.locator('#props').bounding_box()
    pg.screenshot(path='research/004-ui-order/tags.png', clip=box)
    check('ошибок на странице нет', not errs, errs)
    b.close()
print('\nИТОГ: всё прошло' if ok else '\nИТОГ: есть сбои'); sys.exit(0 if ok else 1)
