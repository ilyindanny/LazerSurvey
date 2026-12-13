"""«Вдвинуть»: ровный объект (розетка, кубик) двигается к кривой стене, пока ни один угол задней грани не торчит наружу.
Без поворота — едет как есть. С поворотом — сначала встаёт по среднему наклону стены под собой (вокруг вертикали и/или горизонтали)."""
import io, contextlib
from eng3d import *
with contextlib.redirect_stdout(io.StringIO()):
    import t3d as T

def tris(sc, X):
    out = []
    for _, g, _ in sc.walls:
        for i in range(len(g) - 1):
            for j in range(len(g[0]) - 1):
                a, b, c, d = X[g[i][j]], X[g[i + 1][j]], X[g[i + 1][j + 1]], X[g[i][j + 1]]
                out += [(a, b, c), (a, c, d)]
    return out

def ray(o, d, tri):
    a, b, c = tri; e1, e2 = b - a, c - a; p = np.cross(d, e2); det = e1 @ p
    if abs(det) < 1e-9: return None
    t0 = o - a; u = (t0 @ p) / det; q = np.cross(t0, e1); v = (d @ q) / det
    if u < -1e-9 or v < -1e-9 or u + v > 1 + 1e-9: return None
    return (e2 @ q) / det

def depth(o, d, T_):
    hits = [t for tri in T_ if (t := ray(o, d, tri)) is not None]
    return min(hits, key=abs) if hits else None

def push(box, T_, d, turn=None):
    B = box.copy(); back = [0, 2, 4, 6] if True else None
    if turn:
        # средняя плоскость стены под объектом: точки попадания лучей по сетке задней грани
        pts = []
        lo, hi = B[back].min(0), B[back].max(0)
        for sx in np.linspace(0, 1, 7):
            for sz in np.linspace(0, 1, 7):
                o = np.array([lo[0] + sx * (hi[0] - lo[0]), lo[1], lo[2] + sz * (hi[2] - lo[2])]); t = depth(o, d, T_)
                if t is not None: pts.append(o + t * d)
        P = np.array(pts); cen = P.mean(0)
        # наклон стены: y как функция от x (поворот вокруг вертикали) и от z (наклон вперёд)
        A = np.c_[P[:, 0] - cen[0], P[:, 2] - cen[2], np.ones(len(P))]; ky, kz, _ = np.linalg.lstsq(A, P[:, 1] - cen[1], rcond=None)[0]
        yaw = np.arctan(ky) if 'vert' in turn else 0.0; pitch = np.arctan(kz) if 'hor' in turn else 0.0
        c0 = B.mean(0)
        Rz = np.array([[np.cos(yaw), -np.sin(yaw), 0], [np.sin(yaw), np.cos(yaw), 0], [0, 0, 1]])
        Rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
        B = (B - c0) @ (Rz @ Rx).T + c0
    ts = [depth(B[k], d, T_) for k in back]
    shift = max(ts)                                 # последний угол дошёл: ни один не торчит
    return B + shift * d, ts, shift

# стена с выпуклостью: середина пробита на 40 мм ближе к лазеру, правая часть повёрнута
s = T.front_wall()
s.point('MID', 'F', 1000, 1000); s.point('RM', 'F', 1800, 1000)
s.meas += [('coord', 'BL', 'y', 1000), ('coord', 'TL', 'y', 1000), ('coord', 'BR', 'y', 1060), ('coord', 'TR', 'y', 1060), ('coord', 'MID', 'y', 960)]
X, _, _ = solve(s)
T_ = tris(s, X)
# розетка 80×80 стоит перед стеной на глубине 800 (в комнате), вписана в вид спереди над точкой x 200…280, z 900…980
box = np.array([[x, y, z] for z in (900, 980) for x in (200, 280) for y in (800, 720)], float)
d = np.array([0, 1.0, 0])
for name, turn in [('без поворота', None), ('с поворотом вокруг вертикали', 'vert'), ('с поворотом по двум осям', 'vert+hor')]:
    B, ts, sh = push(box, T_, d, turn)
    gaps = [depth(B[k], d, T_) for k in [0, 2, 4, 6]]
    print(f'{name:30s} сдвиг {sh:6.1f} мм | задние углы до стены после: ' + ' '.join(f'{g:+5.1f}' for g in gaps) + '  (0 — касается, минус — утоплен)')
import time; t0 = time.time(); [push(box, T_, d, 'vert+hor') for _ in range(20)]; print(f'время одного «вдвинуть» (Python, {len(T_)} треугольников): {(time.time()-t0)/20*1000:.0f} мс')
