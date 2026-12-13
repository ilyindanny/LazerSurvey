from eng2 import *
import t2
f = lambda s, ks: ' '.join(f"{k}=({s.pos[k][0]:.0f},{s.pos[k][1]:.0f})" for k in ks)
K = ['PL','L0','R0','PR']
s = t2.niche()
for m in [('coord','PL',0,-1050), ('coord','F',1,1000), ('dist','PL','PR',2200)]: s = enter(s, m)
print('до            ', f(s, K))
s2 = enter(s, ('coord','PL',0,-1100)); print('левую перемерил -1100', f(s2, K), ' |PR-PL|=%.1f' % np.linalg.norm(s2.pos['PR']-s2.pos['PL']))
# вектор вдоль той же стены: от угла L0 (поле) до PL, 600 по стене (нарисовано 300)
s = t2.niche(); s = enter(s, ('coord','PL',0,-1000))
import time; t0 = time.time()
s3 = enter(s, ('dist','L0','PL',600)); print('вдоль стены 600', f(s3, ['L1','PL','L0','F']), ' |PL-L0|=%.1f' % np.linalg.norm(s3.pos['PL']-s3.pos['L0']), ' %.1fс' % (time.time()-t0))
s4 = enter(s, ('dist','L0','PL',600), {'src_fixed': False}); print('  без «источник стоит»', f(s4, ['L1','PL','L0','F']), ' |PL-L0|=%.1f' % np.linalg.norm(s4.pos['PL']-s4.pos['L0']))
