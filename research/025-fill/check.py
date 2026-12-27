"""Проверки прогонов run.py: длины векторов, сообщения, высоты, повторный пересчёт, отход от настоящей комнаты, шаги
(усиление, сдвиг поперёк оси вектора), порядок ввода. python3 check.py out.json"""
import sys, json
from collections import defaultdict
D = json.load(open(sys.argv[1], encoding='utf-8'))
drawn, vecs, cols = D['drawn'], {v['id']: v for v in D['vecs']}, D['cols']
col_of = {p: c for c, pts in cols.items() for p in pts}
AX = 'XYZ'
def d3(a, b): return max(abs(a[k] - b[k]) for k in range(3))

summary = []
byscen = defaultdict(list)
for r in D['runs']:
    flags = []
    fin = r['final']
    # 1. длины: цель стоит от источника ровно на длину по своей оси
    for vid, L in r['lengths'].items():
        v = vecs[vid]; got = sum((fin[v['to']][k] - fin[v['from']][k]) ** 2 for k in range(3)) ** 0.5
        if abs(got - L) > 0.05: flags.append(f'длина {vid} ({v["from"]}→{v["to"]} по {AX[v["axis"]]}): {L} задано, стоит {got:.1f}')
    # 2. сообщения программы
    for st in r['log']:
        if st['err'] or st['note']: flags.append(f'сообщение при {st["vid"]}={st["L"]}: {st["err"] or st["note"]}')
    # 3. высота не должна меняться: числа только по ширине и глубине
    for nid, p in fin.items():
        if abs(p[2] - drawn[nid][2]) > 0.05: flags.append(f'высота {nid} ушла: {drawn[nid][2]:.1f} → {p[2]:.1f}')
    # 4. повторный пересчёт ничего не меняет
    mv = max(d3(fin[k], r['again'][k]) for k in fin)
    if mv > 0.01: flags.append(f'повторный пересчёт сдвинул на {mv:.2f}')
    # 5. сравнение с настоящей комнатой (там, где она жёсткая: сдвиги и наклоны вертикалей)
    if r['rigid']:
        worst = sorted(((max(abs(fin[k][a] - r['true'][k][a]) for a in (0, 1)), k) for k in fin), reverse=True)
        for dv, k in worst[:6]:
            if dv > 0.5: flags.append(f'от настоящей комнаты {k} ({col_of.get(k)}): {dv:.1f} мм — стоит {[round(x, 1) for x in fin[k][:2]]}, должна {[round(x, 1) for x in r["true"][k][:2]]}')
    # 6. шаг: кто сдвинулся сильнее изменения длины (усиление) и поперёк оси вектора
    for st in r['log']:
        v = vecs[st['vid']]; a = v['axis']
        dL = abs(sum((st['before'][v['to']][k] - st['before'][v['from']][k]) ** 2 for k in range(3)) ** 0.5 - st['L'])
        for k in st['after']:
            m = [abs(st['after'][k][q] - st['before'][k][q]) for q in range(3)]
            if m[a] > dL * 1.5 + 1: flags.append(f'шаг {st["vid"]}={st["L"]} (изменение {dL:.1f}): {k} сдвинулась по {AX[a]} на {m[a]:.1f}')
            for q in (0, 1):
                if q != a and m[q] > 0.5: flags.append(f'шаг {st["vid"]}={st["L"]} по {AX[a]}: {k} сдвинулась поперёк, по {AX[q]} на {m[q]:.1f}')
    r['flags'] = flags; byscen[r['scenario']].append(r)

# 7. порядок ввода: одни и те же числа — одна картинка
for name, rs in byscen.items():
    base = rs[0]['final']
    for r in rs[1:]:
        dv = max((d3(r['final'][k], base[k]), k) for k in base)
        if dv[0] > 0.5: r['flags'].append(f'порядок: от «{rs[0]["order"]}» отличается до {dv[0]:.1f} мм ({dv[1]})')

for name, rs in byscen.items():
    print(f'=== {name}: {rs[0]["what"]}')
    for r in rs:
        print(f'  [{r["order"]}] {"чисто" if not r["flags"] else str(len(r["flags"])) + " замечаний"}')
        seen = set()
        for f in r['flags']:
            key = f.split(':')[0][:40]
            if key in seen: continue
            seen.add(key); print('     ', f)
json.dump({r['scenario'] + '|' + r['order']: r['flags'] for r in D['runs']}, open(sys.argv[1].replace('.json', '.flags.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
