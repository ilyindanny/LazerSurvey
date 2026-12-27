"""Шапки вертикали и вектора во всю вертикаль (099, 100) на нише автора с уступом (research/021-axes). Сервер на 5173,
затем python3 e2e_heads.py. Шапка даёт число всем точкам без своего; своё перебивает, сняли своё — снова от шапки, сняли
шапку — уходят только её числа. Так же длина шапки у пар. «Удалить» по ответной на крае стены — точка стены остаётся, её
пара уходит и назад не встаёт; Ctrl+Z возвращает."""
from playwright.sync_api import sync_playwright
TEXT = open(__file__.replace('008-app/e2e_heads.py', '021-axes/author-2026-12-27-niche-ledge.json'), encoding='utf-8').read()
ok = []
def check(c, w): ok.append(bool(c)); print(('ok   ' if c else 'FAIL ') + w)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    S = lambda js, a=None: pg.evaluate(js, a)
    pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
    S("async t => { await window.__app.openFile(t); }", TEXT); pg.wait_for_function("window.__app.sc.nodes.size > 0")
    cp = lambda: S("(() => { const sc = window.__app.sc; return sc.meas.filter(m => m.kind === 'coord').map(m => [m.node, m.axis, m.value, !!m.col]); })()")
    L = ['n2962', 'n3039', 'n3041', 'n2966']
    # шапка вертикали: копии у всех её точек, своё число перебивает, снял своё — копия вернулась, сняли шапку — копии ушли
    S("window.__app.setHead('c3047', 1, 100)")
    c = cp(); check(sorted(x[0] for x in c if x[1] == 1 and x[3]) == sorted(L) and all(abs(x[2] + 100) < 1e-9 for x in c if x[3]), f'шапка 100 по зелёному — у всех четырёх точек (со стороной): {c}')
    S("window.__app.measure('n3039', 1, 120)")
    c = cp(); own = [x for x in c if x[0] == 'n3039' and x[1] == 1]
    check(len(own) == 1 and not own[0][3] and abs(abs(own[0][2]) - 120) < 1e-9, f'своё 120 у одной — у неё своё, без копии: {own}')
    S("window.__app.unmeasure('n3039', 1)")
    c = cp(); own = [x for x in c if x[0] == 'n3039' and x[1] == 1]
    check(len(own) == 1 and own[0][3] and abs(own[0][2] + 100) < 1e-9, f'сняла своё — снова от шапки: {own}')
    S("window.__app.measure('n3041', 1, 110)"); S("window.__app.setHead('c3047', 1, null)")
    c = cp(); check([x[0] for x in c if x[1] == 1 and x[3]] == [] and [x[0] for x in c if x[1] == 1] == ['n3041'], f'сняли шапку — копий нет, своё у n3041 осталось: {c}')
    S("window.__app.unmeasure('n3041', 1)")
    # шапка вектора во всю вертикаль: длина у всех пар, своя перебивает и остаётся, когда шапку сняли
    ln = lambda: S("(() => { const sc = window.__app.sc; return ['v3057','v3058','v3059','v3060'].map(id => { const m = sc.meas.find(x => x.id === id); return [id, m.length, !!m.head]; }); })()")
    S("window.__app.setVHead('g3061', 1000)"); l = ln(); check(all(x[1] == 1000 and x[2] for x in l), f'шапка вектора 1000 — у всех пар: {l}')
    S("window.__app.setVector('v3058', { length: 1100 })"); l = ln(); check(l[1] == ['v3058', 1100, False] and all(x[1] == 1000 for k, x in enumerate(l) if k != 1), f'своя длина у одной пары: {l}')
    S("window.__app.setVHead('g3061', null)"); l = ln(); check(l == [['v3057', None, False], ['v3058', 1100, False], ['v3059', None, False], ['v3060', None, False]], f'сняли шапку — своя осталась, остальные пустые: {l}')
    # ответную, удалённую рукой, назад не ставит
    S("window.__app.sel = new Set(['n:n3055']); window.__app.deleteSelected()")
    gone = S("(() => { const sc = window.__app.sc; return [sc.nodes.has('n3055'), sc.meas.some(m => m.id === 'v3058'), window.__app.sc.vcols.get('g3061')?.pairs ?? null]; })()")
    S("window.__app.recount(() => {})")
    again = S("(() => { const sc = window.__app.sc; return [sc.nodes.has('n3055'), sc.vcols.get('g3061')?.pairs ?? null, sc.nodes.size]; })()")
    check(gone[0] and not gone[1] and again[1] == ['v3057', 'v3059', 'v3060'], f'«Удалить» по ответной на крае стены (069, 094): точка стены осталась, её пара ушла и назад не встаёт: {gone} → {again}')
    S("window.__app.undo()")
    back = S("(() => { const sc = window.__app.sc; return [sc.nodes.has('n3055'), sc.meas.find(m => m.id === 'v3058')?.length ?? null]; })()")
    check(back[0] and back[1] == 1100, f'Ctrl+Z — вернулась со своей длиной: {back}')
    check(not errs, f'ошибок на странице нет: {errs[:2]}')
print(f'{sum(ok)}/{len(ok)}')
