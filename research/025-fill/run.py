"""Прогон заполнения (research/025-fill): ниша автора с уступом (research/021-axes/author-2026-12-27-niche-ledge.json)
заполняется длинами векторов разными способами через само приложение (app.setVector — тот же путь, что поле меню).
Сценарии — «настоящая комната» (сдвиги и наклоны вертикалей), длины — расстояния в ней; порядки ввода — по связкам,
обратно, трижды вперемешку. Сервер на 5173, затем: python3 run.py out.json; python3 check.py out.json"""
import sys, json, random, copy
from playwright.sync_api import sync_playwright

SRC = __file__.replace('025-fill/run.py', '021-axes/author-2026-12-27-niche-ledge.json')
TEXT = open(SRC, encoding='utf-8').read()
zone = json.loads(json.loads(TEXT)['object']['zones'][0]['doc'])
NODES = {n[0]: n[1] for n in zone['scene']['nodes']}
VECS = [m for m in zone['scene']['meas'] if m['kind'] == 'vector']
COLS = {c['id']: c['pts'] for c in zone['scene']['cols']}
GROUPS = [g['pairs'] for g in zone['scene']['vcols']]
COL_OF = {p: cid for cid, pts in COLS.items() for p in pts}
ZF = -130.0

def true_geom(dev):
    """dev: col -> (dx, dy, tx, ty) — сдвиг в плане и наклон (мм на 1000 мм высоты от пола); точки — по своей вертикали.
    Отдельные точки: dev['pt:<id>'] = (dx, dy)."""
    T = {}
    for nid, p in NODES.items():
        dx, dy, tx, ty = dev.get(COL_OF.get(nid, ''), (0, 0, 0, 0))
        h = (p[2] - ZF) / 1000.0
        q = [p[0] + dx + tx * h, p[1] + dy + ty * h, p[2]]
        ex = dev.get('pt:' + nid)
        if ex: q[0] += ex[0]; q[1] += ex[1]
        T[nid] = q
    return T

def lengths(T):
    # длина вектора — расстояние между точками (дальномер меряет отрезок), а не разница по оси
    return {v['id']: round(sum((T[v['to']][k] - T[v['from']][k]) ** 2 for k in range(3)) ** 0.5, 1) for v in VECS}

def scenarios():
    S = []
    S.append(('ровно', 'длины как нарисовано — ничего не должно сдвинуться', {}, None, True))
    S.append(('шире', 'ниша шире на 30: правая сторона (простенок, правая стена) дальше по ширине', {c: (0, 30, 0, 0) for c in ['c3023', 'c3032', 'c3038', 'c3054']}, None, True))
    S.append(('глубже', 'боковые стены длиннее на 30 к лазеру', {c: (-30, 0, 0, 0) for c in ['c3047', 'c3054']}, None, True))
    S.append(('наклон', 'ближняя правая вертикаль завалена: низ +10, верх -10 по ширине', {'c3054': (0, 10, 0, -20)}, None, True))
    S.append(('перекос', 'правая стена в плане косая: ближний край на 20 дальше', {'c3054': (0, 20, 0, 0)}, None, True))
    S.append(('уступ', 'верхний фронт на 20 глубже (уступ 120 вместо 100)', {c: (-20, 0, 0, 0) for c in ['c3026', 'c3032', 'c3038']}, None, True))
    rnd = random.Random(5); dev = {}
    for nid in NODES:
        if COL_OF[nid] in ('c3016', 'c3026'): continue                     # левая стена у фронта — опора, её не мерят
        dev['pt:' + nid] = (rnd.uniform(-15, 15), rnd.uniform(-15, 15))
    S.append(('бугры', 'каждая точка сама по себе ±15 мм (стены неровные)', dev, None, False))
    S.append(('опечатка', 'всё ровно, но ширина у ближнего края на 470 набрана 1100 вместо 1000', {}, {'v3058': 1100.0}, False))
    S.append(('частично', 'шире на 30 и глубже на 30, но по одному вектору в каждой связке (средний)', {**{c: (0, 30, 0, 0) for c in ['c3023', 'c3032', 'c3038']}, 'c3054': (-30, 30, 0, 0), 'c3047': (-30, 0, 0, 0)}, 'partial', True))
    S.append(('всё сразу', 'шире, глубже, правая стена косая, уступ глубже', {'c3023': (0, 30, 0, 0), 'c3032': (-20, 30, 0, 0), 'c3038': (-20, 30, 0, 0), 'c3054': (-30, 50, 0, 0), 'c3047': (-30, 0, 0, 0), 'c3026': (-20, 0, 0, 0)}, None, True))
    return S

PARTIAL = ['v3020', 'v3024', 'v3030', 'v3036', 'v3044', 'v3051', 'v3058']

def orders(ids):
    nat = [v for g in GROUPS for v in g if v in ids]
    out = [('по связкам', nat), ('обратно', list(reversed(nat)))]
    for s in (1, 2, 3):
        o = nat[:]; random.Random(s).shuffle(o); out.append((f'вперемешку {s}', o))
    return out

POS = "(() => { const a = window.__app, r = {}; for (const id of a.sc.nodes.keys()) r[id] = [...a.sc.p(id)]; return r; })()"

def run(pg, steps):
    pg.evaluate("async t => { await window.__app.openFile(t); }", TEXT)
    pg.wait_for_function("window.__app && window.__app.sc.nodes.size > 0")
    log = []; prev = pg.evaluate(POS)
    for vid, L in steps:
        note = pg.evaluate("([id, L]) => { const a = window.__app; a.notice = ''; const e = a.setVector(id, { length: L }); return [e || '', a.notice || '']; }", [vid, L])
        now = pg.evaluate(POS); log.append({'vid': vid, 'L': L, 'err': note[0], 'note': note[1], 'before': prev, 'after': now}); prev = now
    again = pg.evaluate("(() => { const a = window.__app; a.recount(() => {}); return null; })()")
    final2 = pg.evaluate(POS)
    text = pg.evaluate("async () => { const a = window.__app; await a.flush(); return await a.lib.exportObject(a.where().object.id); }")
    return log, prev, final2, text

def main(out):
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://localhost:5173/'); pg.wait_for_function('window.__app')
        for name, what, dev, extra, rigid in scenarios():
            T = true_geom(dev); Ls = lengths(T)
            if isinstance(extra, dict): Ls.update(extra)
            ids = PARTIAL if extra == 'partial' else [v['id'] for v in VECS]
            for oname, o in orders(ids):
                log, final, final2, text = run(pg, [(v, Ls[v]) for v in o])
                res.append({'scenario': name, 'what': what, 'rigid': rigid, 'order': oname, 'true': T, 'lengths': {v: Ls[v] for v in ids},
                            'log': log, 'final': final, 'again': final2, 'text': text})
                print(name, oname, 'ok', flush=True)
        print('ошибки страницы:', errs[:3])
    json.dump({'drawn': NODES, 'vecs': VECS, 'cols': COLS, 'runs': res}, open(out, 'w', encoding='utf-8'), ensure_ascii=False)

if __name__ == '__main__':
    main(sys.argv[1])
