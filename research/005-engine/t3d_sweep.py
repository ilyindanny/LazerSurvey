import io, contextlib
from eng3d import *
with contextlib.redirect_stdout(io.StringIO()):
    import t3d as T

def cont(cfg):
    s = Scene(nv=10); s.wall('F', (-1000, 1000), (1000, 1000), 2000, nu=10)
    s.point('BL', 'F', 0, 1000); s.point('BM', 'F', 1000, 1000); s.point('BR', 'F', 2000, 1000)
    s.meas += [('coord', 'BL', 'y', 1100), ('coord', 'BM', 'y', 1150)]
    X, _, _ = solve(s, cfg); return where(s, X, 'BR')[1]
print('изгиб  натяжение  | окно (было −300…300) | продолжение: левый 1100, центр 1150 → правый (прямая: 1200)')
for bend, spread in [(1, 0), (1, 1), (0.1, 1), (0.01, 1), (0.001, 1), (0, 1)]:
    cfg = {'bend': bend, 'spread': spread}
    X, B, _ = solve(T.corners(T.front_wall(), tr_x=1400), cfg)
    lo, hi = B['win'].min(0), B['win'].max(0)
    print(f'{bend:6g} {spread:6g}     | x {lo[0]:5.0f}…{hi[0]:5.0f}          | {cont(cfg):.0f}')
