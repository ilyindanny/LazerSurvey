import io, contextlib
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from eng3d import *
with contextlib.redirect_stdout(io.StringIO()):
    import t3d as T
plt.rcParams.update({'font.size': 9, 'axes.titlesize': 10})
G, K, R, O = '#c4c4c4', '#1d1d1f', '#c0392b', '#e67e22'
def mesh(ax, s, X, col, lw=.7, proj=None):
    for _, g, _ in s.walls:
        for i in range(len(g)):
            for j in range(len(g[0])):
                for di, dj in ((1, 0), (0, 1)):
                    if i + di < len(g) and j + dj < len(g[0]):
                        p, q = X[g[i][j]], X[g[i + di][j + dj]]
                        if proj: ax.plot(*zip(proj(p), proj(q)), color=col, lw=lw)
                        else: ax.plot(*zip(p, q), color=col, lw=lw)
def boxp(ax, Bx, col, lw=1.6, proj=None):
    E = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]
    for i, j in E:
        if proj: ax.plot(*zip(proj(Bx[i]), proj(Bx[j])), color=col, lw=lw)
        else: ax.plot(*zip(Bx[i], Bx[j]), color=col, lw=lw)
fv = lambda p: (p[0], p[2])
fig = plt.figure(figsize=(14, 4.4))
# 1. стена с окном: угол уехал на 400
ax = fig.add_subplot(1, 4, 1); s = T.corners(T.front_wall(), tr_x=1400); X, B, _ = solve(s); P0 = np.array(s.P)
mesh(ax, s, P0, G, proj=fv); mesh(ax, s, X, K, .6, proj=fv); boxp(ax, np.array(s.boxes['win']['c']), G, proj=fv); boxp(ax, B['win'], R, proj=fv)
Xc, Bc, _ = solve(s, {'anchor': 'center'}); boxp(ax, Bc['win'], O, 1, proj=fv)
ax.set_aspect('equal'); ax.set_title('вид спереди: правый верх уехал на 400\nкрасное окно стоит (от угла и пола); оранжевое — «фотошоп»')
# 2. потолок 1900/2100 + балка
ax = fig.add_subplot(1, 4, 2); s = T.beam(); s = T.corners(s, tl_z=1900, tr_z=2100); s.meas += [('coord', 'box:beam:0', 'z', 1700)]
X, B, _ = solve(s); P0 = np.array(s.P); mesh(ax, s, P0, G, proj=fv); mesh(ax, s, X, K, .6, proj=fv)
for bn in B: boxp(ax, np.array(s.boxes[bn]['c']), G, 1, proj=fv); boxp(ax, B[bn], R, 1.4, proj=fv)
ax.set_aspect('equal'); ax.set_title('потолок 1900 / 2100, низ балки 1700\nбалка держится за потолок и выросла')
# 3. ниша в объёме: ортогональный вектор
ax = fig.add_subplot(1, 4, 3, projection='3d'); s = T.niche(); s.meas += [('coord', 'PL', 'x', -1050), ('coord', 'F0', 'y', 1000), ('vec', 'PL', 'PR', 2200, 'x')]
X, B, _ = solve(s); mesh(ax, s, np.array(s.P), G, .5); mesh(ax, s, X, K, .6); ax.plot(*zip(where(s, X, 'PL'), where(s, X, 'PR')), color=R, lw=2)
ax.scatter([0], [0], [0], color=R, marker='+', s=80); ax.view_init(28, -62); ax.set_title('ниша: вектор 2200 берёт x\nправая стена уехала целиком'); ax.set_box_aspect((2.4, 1, 2))
# 4. ниша: косой вектор
ax = fig.add_subplot(1, 4, 4, projection='3d'); s = T.niche(); s.meas += [('coord', 'PL', 'x', -1050), ('coord', 'F0', 'y', 1000), ('coord', 'PR2', 'x', 1100), ('vec', 'PL', 'PR2', 2160, 'y')]
X, B, _ = solve(s); mesh(ax, s, np.array(s.P), G, .5); mesh(ax, s, X, K, .6); ax.plot(*zip(where(s, X, 'PL'), where(s, X, 'PR2')), color=R, lw=2)
ax.scatter([0], [0], [0], color=R, marker='+', s=80); ax.view_init(28, -62); ax.set_title('косой: правая по лучу 1100, вектор 2160\nберёт y — точка доехала вдоль стены'); ax.set_box_aspect((2.4, 1, 2))
fig.tight_layout(); fig.savefig('fig4_3d.png', dpi=110); print('ok')
