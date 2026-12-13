from eng2 import *
f = lambda s, ks: ' '.join(f"{k}=({s.pos[k][0]:.0f},{s.pos[k][1]:.1f})" for k in ks)
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s
W = ['A','M','B']
print('СТЕНА')
s1 = enter(wall(), ('coord','A',1,200)); print('  A=200          ', f(s1, W))
s2 = enter(s1, ('coord','B',1,500));     print('  +B=500         ', f(s2, W))
s3 = enter(enter(wall(), ('coord','A',1,100)), ('coord','M',1,150)); print('  A=100,M=150    ', f(s3, W))
t = wall()
for v in [('coord','A',1,100), ('coord','B',1,5000), ('coord','B',1,500)]: t = enter(t, v)
print('  B 5000→500     ', f(t, W))
s4 = enter(s2, ('coord','M',1,330)); print('  A200 B500 M330 ', f(s4, W))
def niche():
    s = Scene()
    for n, x, y in [('L1', -1000, 300), ('PL', -1000, 700), ('L0', -1000, 1000), ('F', 0, 1000), ('R0', 1000, 1000), ('PR', 1000, 500), ('R1', 1000, 300)]:
        s.node(n, x, y)
    s.line('L1', 'PL', 'L0', 'F', 'R0', 'PR', 'R1'); return s
K = ['L1','PL','L0','F','R0','PR','R1']
print('НИША')
s = enter(niche(), ('coord','PL',0,-1050)); print('  левая x=-1050  ', f(s, K))
s = enter(s, ('coord','F',1,1000));         print('  фронт y=1000   ', f(s, K))
o = enter(s, ('dist','PL','PR',2200));      print('  вектор 2200    ', f(o, K), ' |PR-PL|=%.1f' % np.linalg.norm(o.pos['PR']-o.pos['PL']))
d = enter(s, ('coord','PR',0,1100)); d = enter(d, ('dist','PL','PR',2160))
print('  косой 2160     ', f(d, K), ' |PR-PL|=%.1f' % np.linalg.norm(d.pos['PR']-d.pos['PL']), ' ожидание PR.y≈', round(700 - np.sqrt(2160**2-2150**2), 1))
