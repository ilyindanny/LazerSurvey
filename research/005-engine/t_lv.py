from eng2 import *
import t2, t_cube as T
f = lambda s, ks: ' '.join(f"{k}=({s.pos[k][0]:.0f},{s.pos[k][1]:.0f})" for k in ks)
E = enter_lv
s = t2.niche()
for m in [('coord','PL',0,-1050), ('coord','F',1,1000), ('dist','PL','PR',2200)]: s = E(s, m)
print('ниша, вектор 2200   ', f(s, ['L1','PL','L0','F','R0','PR','R1']), ' |PR-PL|=%.1f' % np.linalg.norm(s.pos['PR']-s.pos['PL']))
s2 = E(s, ('coord','PL',0,-1100)); print('левую перемерил     ', f(s2, ['PL','L0','R0','PR']), ' |PR-PL|=%.1f' % np.linalg.norm(s2.pos['PR']-s2.pos['PL']))
d = t2.niche()
for m in [('coord','PL',0,-1050), ('coord','F',1,1000), ('coord','PR',0,1100), ('dist','PL','PR',2160)]: d = E(d, m)
print('косой 2160          ', f(d, ['PL','R0','PR','R1']), ' |PR-PL|=%.1f' % np.linalg.norm(d.pos['PR']-d.pos['PL']), ' ожид. PR.y', round(d.pos['PL'][1] - np.sqrt(2160**2 - (1100 - d.pos['PL'][0])**2), 1))
s = t2.niche(); s = E(s, ('coord','PL',0,-1000)); s3 = E(s, ('dist','L0','PL',600))
print('вдоль стены 600     ', f(s3, ['L1','PL','L0','F']), ' |PL-L0|=%.1f' % np.linalg.norm(s3.pos['PL']-s3.pos['L0']))
g = E(T.front(), ('coord','b0',1,1700)); print('низ балки 1700      ', f(g, T.B), '| розетка', f(g, T.S), '| верх стены', f(g, T.Wn))
a = E(T.front(), ('coord','c0',0,350)); b = E(a, ('coord','c1',0,700)); print('кубик 350 → 700     ', f(b, T.C))
