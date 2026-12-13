from eng import *
CFG = {'w_ring': 1e5, 'w_body': 1e5, 'w_turn': 1e6, 'rest': 'drawn', 'kink': 1.0, 'w_meas': 1e9}
def niche():
    s = Scene()
    # лазер в (0,0); фронт на глубине y=1000; боковые стены идут к нам до y=300
    for n, x, y in [('L1', -1000, 300), ('PL', -1000, 700), ('L0', -1000, 1000), ('F', 0, 1000), ('R0', 1000, 1000), ('PR', 1000, 500), ('R1', 1000, 300)]:
        s.node(n, x, y)
    s.line('L1', 'PL', 'L0', 'F', 'R0', 'PR', 'R1')
    return s
f = lambda s, ks: ' '.join(f"{k}=({s.pos[k][0]:.0f},{s.pos[k][1]:.0f})" for k in ks)
K = ['L1','PL','L0','F','R0','PR','R1']
s = niche()
s = enter(s, ('coord','PL',0,-1050), CFG); print('левая x=-1050   ', f(s, K))
s = enter(s, ('coord','F',1,1000), CFG);   print('фронт y=1000    ', f(s, K))
o = enter(s, ('dist','PL','PR',2200), CFG); print('вектор 2200     ', f(o, K), ' |PR-PL|=%.1f' % np.linalg.norm(o.pos['PR']-o.pos['PL']))
# косой: правая стена по лучу x=1100 в точке PR, и вектор от PL длиной 2160
d = enter(s, ('coord','PR',0,1100), CFG); d = enter(d, ('dist','PL','PR',2160), CFG)
print('косой 2160      ', f(d, K), ' |PR-PL|=%.1f' % np.linalg.norm(d.pos['PR']-d.pos['PL']), ' ожидание PR.y≈', round(700 - np.sqrt(2160**2-2150**2), 1))
