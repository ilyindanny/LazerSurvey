from eng3d import *
import time
np.set_printoptions(suppress=True)
V = lambda p: '(' + ', '.join(f'{v:.0f}' for v in p) + ')'
def boxinfo(B):
    lo, hi = B.min(0), B.max(0); return f'x {lo[0]:.0f}…{hi[0]:.0f}, z {lo[2]:.0f}…{hi[2]:.0f}'

def front_wall(nu=10):
    s = Scene(nv=10); s.wall('F', (-1000, 1000), (1000, 1000), 2000, nu=nu)
    for n, a, h in [('BL', 0, 0), ('BR', 2000, 0), ('TR', 2000, 2000), ('TL', 0, 2000)]: s.point(n, 'F', a, h)
    s.box('win', 'F', 700, 800, 600, 800)          # окно посередине
    return s
def corners(s, tr_x=1000, tl_z=2000, tr_z=2000):
    s.meas += [('coord', 'BL', 'x', -1000), ('coord', 'BL', 'y', 1000), ('coord', 'BL', 'z', 0),
               ('coord', 'BR', 'x', 1000), ('coord', 'BR', 'y', 1000), ('coord', 'BR', 'z', 0),
               ('coord', 'TL', 'x', -1000), ('coord', 'TL', 'y', 1000), ('coord', 'TL', 'z', tl_z),
               ('coord', 'TR', 'x', tr_x), ('coord', 'TR', 'y', 1000), ('coord', 'TR', 'z', tr_z)]
    return s

print('1. ПРАВЫЙ ВЕРХНИЙ УГОЛ УЕХАЛ ВПРАВО НА 400 (окно нарисовано x −300…300, z 800…1600)')
for name, cfg in [('плавно на всю стену', {}), ('локальнее (натяжение 1)', {'spread': 1.0}), ('ещё локальнее (натяжение 20)', {'spread': 20.0})]:
    X, B, _ = solve(corners(front_wall(), tr_x=1400), cfg)
    print(f'   {name:28s} окно: {boxinfo(B["win"])}')
print('2. ПОТОЛОК: левый верх 1900, правый 2100')
X, B, _ = solve(corners(front_wall(), tl_z=1900, tr_z=2100))
print('   окно:', boxinfo(B['win']), '| верх стены по середине z =', f"{(X[np.array(front_wall()._cell('F', 0.5, 1.0))[:, 0].astype(int)][:, 2] * np.array(front_wall()._cell('F', 0.5, 1.0))[:, 1]).sum():.0f}")

def niche():
    s = Scene(nv=6)
    s.wall('L', (-1000, 300), (-1000, 1000), 2000, nu=7); s.wall('F', (-1000, 1000), (1000, 1000), 2000, nu=10); s.wall('R', (1000, 1000), (1000, 300), 2000, nu=7)
    s.point('PL', 'L', 400, 1000); s.point('F0', 'F', 1000, 1000); s.point('PR', 'R', 300, 1000); s.point('PR2', 'R', 500, 1000)
    s.point('RF', 'R', 700, 1000)   # дальний край правой стены
    return s
print('3. НИША: левая x=−1050, фронт y=1000, вектор PL→PR 2200 берёт x')
s = niche(); s.meas += [('coord', 'PL', 'x', -1050), ('coord', 'F0', 'y', 1000), ('vec', 'PL', 'PR', 2200, 'x')]
X, B, log = solve(s)
print('   PL', V(where(s, X, 'PL')), 'PR', V(where(s, X, 'PR')), '|PR−PL| =', f"{np.linalg.norm(where(s, X, 'PR') - where(s, X, 'PL')):.1f}", '| дальний край правой', V(where(s, X, 'RF')))
print('4. КОСОЙ: правая по лучу x=1100 в PR2, вектор PL→PR2 2160 берёт y (вдоль правой стены)')
s = niche(); s.meas += [('coord', 'PL', 'x', -1050), ('coord', 'F0', 'y', 1000), ('coord', 'PR2', 'x', 1100), ('vec', 'PL', 'PR2', 2160, 'y')]
X, B, log = solve(s); pl, pr = where(s, X, 'PL'), where(s, X, 'PR2')
print('   PL', V(pl), 'PR2', V(pr), '|PR2−PL| =', f'{np.linalg.norm(pr - pl):.1f}', ' ожидание y =', f'{pl[1] - np.sqrt(2160**2 - (1100 - pl[0])**2 - (pr[2]-pl[2])**2):.1f}')
print('5. ПОВТОРНЫЙ ЗАМЕР ИСТОЧНИКА: левую перемерил x=−1100 — цель идёт за ним')
s = niche(); s.meas += [('coord', 'PL', 'x', -1100), ('coord', 'F0', 'y', 1000), ('vec', 'PL', 'PR', 2200, 'x')]
X, B, _ = solve(s); print('   PR', V(where(s, X, 'PR')), '|PR−PL| =', f"{np.linalg.norm(where(s, X, 'PR') - where(s, X, 'PL')):.1f}")
print('6. ВЕКТОР БЕЗ ДЛИНЫ ничего не двигает')
a = niche(); a.meas += [('coord', 'PL', 'x', -1050)]; Xa, _, _ = solve(a)
b = niche(); b.meas += [('coord', 'PL', 'x', -1050), ('vec', 'PL', 'PR', None, 'x')]; Xb, _, _ = solve(b)
print('   разница положений:', f'{np.abs(Xa - Xb).max():.6f} мм')
print('7. ВЕРТИКАЛЬНЫЙ ВЕКТОР: от пола (z=0) вверх 1750 до точки, нарисованной на 1800')
s = front_wall(); s.point('LO', 'F', 1500, 0); s.point('HI', 'F', 1500, 1800)
s.meas += [('coord', 'LO', 'z', 0), ('coord', 'BL', 'z', 0), ('vec', 'LO', 'HI', 1750, 'z')]
X, B, _ = solve(s); print('   HI', V(where(s, X, 'HI')), ' низ', V(where(s, X, 'LO')))
print('8. БАЛКА у потолка (z 1800…2000, x −1000…0), розетка на уровне 900 и розетка под балкой')
def beam():
    s = front_wall(); s.box('beam', 'F', 0, 1800, 1000, 200, contact='top')
    s.box('s1', 'F', 900, 900, 80, 80); s.box('s2', 'F', 950, 1300, 80, 80)
    s.snaps.append(('same', 'box:s2:0', 'box:beam:1', 'x'))
    return s
s = beam(); s.meas += [('coord', 'box:beam:0', 'z', 1700), ('coord', 'box:s1:0', 'z', 900)]
X, B, _ = solve(s)
print('   балка', boxinfo(B['beam']), '| розетка на 900', boxinfo(B['s1']), '| под балкой', boxinfo(B['s2']), '| окно', boxinfo(B['win']))
print('9. ОПЕЧАТКА: 5000, потом 1400 — то же, что сразу 1400')
X1, B1, _ = solve(corners(front_wall(), tr_x=5000)); X2, B2, _ = solve(corners(front_wall(), tr_x=1400)); X3, B3, _ = solve(corners(front_wall(), tr_x=1400))
print('   при 5000 окно:', boxinfo(B1['win']), '| после исправления разница с «сразу 1400»:', f'{np.abs(X2 - X3).max():.6f} мм')
print('10. РОЗЕТКА, ДОРИСОВАННАЯ НА ИСХОДНОМ ЭСКИЗЕ ПОСЛЕ ЗАМЕРОВ')
s = corners(front_wall(), tl_z=1900, tr_z=2100); s.box('late', 'F', 1800, 1900, 80, 80); X, B, _ = solve(s)
cell = s._cell('F', (1800 + 40) / 2000, (1900 + 40) / 2000)
print('   нарисована x 800…880, z 1900…1980 → встала', boxinfo(B['late']), '(стена под ней сместилась по z на', f"{sum(w * (X[n] - np.array(s.P)[n]) for n, w in cell)[2]:.0f})")
print('11. СКОРОСТЬ (Python/SciPy, разреженно)')
for nu, nv in [(10, 10), (40, 20), (80, 40)]:
    s = Scene(nv=nv)
    for i, (a, b) in enumerate([((-2000, 300), (-2000, 2000)), ((-2000, 2000), (2000, 2000)), ((2000, 2000), (2000, 300)), ((2000, 300), (-2000, 300))]):
        s.wall(f'W{i}', a, b, 2700, nu=nu)
    s.point('a', 'W1', 500, 900); s.point('b', 'W1', 3500, 900); s.point('c', 'W0', 800, 900); s.point('d', 'W2', 800, 900)
    s.meas += [('coord', 'a', 'y', 2010), ('coord', 'b', 'y', 1980), ('coord', 'c', 'x', -2030), ('vec', 'c', 'd', 4100, 'x')]
    t0 = time.time(); solve(s); print(f'   узлов {len(s.P):5d} (неизвестных {3*len(s.P):5d}): {1000*(time.time()-t0):.0f} мс')
