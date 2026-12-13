from eng import *
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s
f = lambda s: ' '.join(f"{k}=({v[0]:.0f},{v[1]:.1f})" for k, v in s.pos.items())
for wr, wt in [(1e4, 1e5), (1e5, 1e5), (1e5, 1e6)]:
    cfg = {'w_ring': wr, 'w_body': wr, 'w_turn': wt, 'rest': 'drawn', 'kink': 1.0, 'w_meas': 1e9}
    print(f'== форма {wr:g}, поворот {wt:g}, место 1e-3')
    s = wall(); s1 = enter(s, ('coord','A',1,200), cfg); print('  A=200          ', f(s1))
    s2 = enter(s1, ('coord','B',1,500), cfg);            print('  +B=500         ', f(s2))
    s = wall(); s3 = enter(s, ('coord','A',1,100), cfg); s3 = enter(s3, ('coord','M',1,150), cfg); print('  A=100,M=150    ', f(s3))
    t = wall(); t = enter(t, ('coord','A',1,100), cfg); t = enter(t, ('coord','B',1,5000), cfg); t = enter(t, ('coord','B',1,500), cfg); print('  B 5000→500     ', f(t))
    s4 = enter(s2, ('coord','M',1,330), cfg); print('  A200 B500 M330 ', f(s4))
