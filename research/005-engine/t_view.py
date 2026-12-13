from eng2 import *
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s
def view(sc, z='A', d='M'):
    """Вид автора: первая полоса от нуля (A→M) всегда стоит так, как нарисована. Возвращает функцию «из мира лазера на экран»."""
    Z0, D0 = sc.drawn[z], sc.drawn[d]; Z1, D1 = sc.pos[z], sc.pos[d]
    t = ang(D0 - Z0) - ang(D1 - Z1); R = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
    return lambda p: R @ (np.asarray(p, float) - Z1) + Z0, np.degrees(t)
f = lambda v, sc: ' '.join(f"{k}=({v(sc.pos[k])[0]:.0f},{v(sc.pos[k])[1]:.0f})" for k in ['A','M','B'])
s = wall()
for m in [('coord','A',1,200), ('coord','B',1,500), ('coord','M',1,360)]:
    s = enter_lv(s, m); v, deg = view(s)
    L = v([0, 0])
    print(f'{m[1]}={m[3]:<4}  мир лазера: ' + ' '.join(f"{k}=({s.pos[k][0]:.0f},{s.pos[k][1]:.0f})" for k in ['A','M','B']),
          f'| на экране: {f(v, s)}  лазер=({L[0]:.0f},{L[1]:.0f}) повёрнут на {deg:+.1f}°')
