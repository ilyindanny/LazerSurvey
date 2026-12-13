import io, contextlib
from eng3d import *
with contextlib.redirect_stdout(io.StringIO()):
    import t3d as T
def cont(cfg):
    s = Scene(nv=10); s.wall('F', (-1000, 1000), (1000, 1000), 2000, nu=10)
    s.point('BL', 'F', 0, 1000); s.point('BM', 'F', 1000, 1000); s.point('BR', 'F', 2000, 1000)
    s.meas += [('coord', 'BL', 'y', 1100), ('coord', 'BM', 'y', 1150)]
    X, _, _ = solve(s, cfg); return where(s, X, 'BR')[1]
def win(cfg, **kw):
    X, B, _ = solve(T.corners(T.front_wall(), **kw), cfg); lo, hi = B['win'].min(0), B['win'].max(0)
    return f'x {lo[0]:5.0f}…{hi[0]:5.0f}, z {lo[2]:4.0f}…{hi[2]:4.0f}'
print('привязка   | угол вправо на 400         | потолок 1900/2100          | продолжение (прямая 1200)')
for anc in ['center', 'edges']:
    cfg = {'anchor': anc}
    print(f'{anc:10s} | {win(cfg, tr_x=1400)} | {win(cfg, tl_z=1900, tr_z=2100)} | {cont(cfg):.0f}')
# окно у правого края, правый край по середине высоты уехал
s = T.front_wall(); s.box('w2', 'F', 1500, 800, 400, 800)
X, B, _ = solve(T.corners(s, tr_x=1400)); lo, hi = B['w2'].min(0), B['w2'].max(0)
print(f'окно у правого края (было x 500…900): x {lo[0]:.0f}…{hi[0]:.0f} — едет с правым краем на своей высоте')
