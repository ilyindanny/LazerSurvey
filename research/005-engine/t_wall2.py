from eng import *
import sys
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s
f = lambda s: ' '.join(f"{k}=({v[0]:.0f},{v[1]:.1f})" for k, v in s.pos.items())
for name, cfg in [('было', {}), ('сдвиг<поворот', {'w_turn': 1e4}), ('+форма как нарисована', {'w_turn': 1e4, 'rest': 'drawn'})]:
    print('==', name)
    s = wall(); s1 = enter(s, ('coord','A',1,200), cfg); print('  A=200          ', f(s1))
    s2 = enter(s1, ('coord','B',1,500), cfg);            print('  +B=500         ', f(s2))
    s = wall(); s3 = enter(s, ('coord','A',1,100), cfg); s3 = enter(s3, ('coord','M',1,150), cfg); print('  A=100,M=150    ', f(s3))
    t = wall(); t = enter(t, ('coord','A',1,100), cfg); t = enter(t, ('coord','B',1,5000), cfg); t = enter(t, ('coord','B',1,500), cfg); print('  B 5000→500     ', f(t))
    d = wall(); d = enter(d, ('coord','A',1,100), cfg); d = enter(d, ('coord','B',1,500), cfg); print('  B сразу 500    ', f(d))
