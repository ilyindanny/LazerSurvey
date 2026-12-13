from eng import *
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s
f = lambda s: {k: tuple(np.round(v, 1)) for k, v in s.pos.items()}
s = wall()
s1 = enter(s, ('coord', 'A', 1, 200));            print('A=200          ', f(s1))
s2 = enter(s1, ('coord', 'B', 1, 500));           print('+B=500         ', f(s2))
s = wall(); s3 = enter(s, ('coord', 'A', 1, 100)); s3 = enter(s3, ('coord', 'M', 1, 150)); print('A=100,M=150    ', f(s3))
rb = rbf_field([[-1000,100],[0,100]], [[-1000,100],[0,150]]); print('  нынешнее поле: B ->', np.round(rb([1000,100]),1))
# опечатка и исправление без отмены
s = wall(); t = enter(s, ('coord','A',1,100)); t = enter(t, ('coord','B',1,5000)); t = enter(t, ('coord','B',1,500)); print('B 5000 потом 500', f(t))
d = wall(); d = enter(d, ('coord','A',1,100)); d = enter(d, ('coord','B',1,500)); print('B сразу 500     ', f(d))
