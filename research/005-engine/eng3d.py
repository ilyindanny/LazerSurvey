"""Прототип движка в объёме (этап 1). Мир лазера: x — вдоль фронта (зелёный луч), y — глубина (синий), z — высота.

Два шага на каждом уровне зависимостей:
  математика — точные числа замеров: координата от луча; вектор берёт одну координату цели и находит её
               по длине из трёх координат источника и двух других координат цели (они даны замером или полем);
  поле       — смещение нарисованного эскиза, чтобы он прошёл через точные числа и при этом сломался как можно меньше.
Поле считается каждый раз от нарисованного эскиза (память о том, каким всё было нарисовано) — пересчёт однозначный.
Связи: стены — сетки на своих плоскостях, общие узлы в углах (прилипание); ровный объект едет гранями;
приклеенный объект не тянет основу; прилипание «одна вертикаль / один уровень» держит общую координату.
Все веса — FIELD (будущий файл настроек поля).
"""
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl

FIELD = dict(
    pin=1e6,      # точное число (замер или результат вектора)
    bend=1.0,     # сопротивление изгибу стены: держит прямые прямыми и даёт продолжение
    spread=0.0,   # «натяжение»: больше — изменение гаснет ближе к месту замера (локальнее), меньше — плавно на всю стену
    rest=1e-6,    # всё, что ничем не связано, стоит на месте
    box=1e4,      # ровный объект: грани едут целиком, объект не перекашивается
    size=1.0,     # ровный объект меняет размер, только если замеры требуют (дешевле, чем перекос)
    glue=1e4,     # приклеенное держит своё место на основе
    snap=1e4,     # прилипание: одна вертикаль / один уровень
    anchor='edges',  # объект на стене держит расстояние до ближайшего края стены и до пола ('center' — едет с местом стены под собой)
)
AX = {'x': 0, 'y': 1, 'z': 2}


class Scene:
    def __init__(self, nv=5):
        self.nv = nv                 # делений по высоте у всех стен (чтобы углы совпадали)
        self.P = []                  # нарисованные узлы сетки
        self.key = {}                # совпадающие узлы — один узел (углы стен, прилипание)
        self.nbr = {}                # соседи по сетке
        self.walls = []              # (имя, [[узлы по высоте] по ширине], углы)
        self.pts = {}                # точки замера: имя -> (стена, u, v) — место на нарисованной стене
        self.boxes = {}              # ровные объекты: имя -> dict(c=[8 углов], wall, anchor(u,v))
        self.meas = []               # ('coord', точка, ось, число) | ('vec', источник, цель, длина или None, ось цели)
        self.snaps = []              # ('same', A, B, ось) — A, B: точки или 'box:имя:угол'

    def _node(self, p):
        k = tuple(np.round(p, 3))
        if k not in self.key:
            self.key[k] = len(self.P); self.P.append(np.array(p, float)); self.nbr[self.key[k]] = set()
        return self.key[k]

    def wall(self, name, a, b, h, nu=8):
        """Стена: отрезок плана a→b, высота h. Сетка nu × nv на её плоскости."""
        a, b = np.array(a, float), np.array(b, float)
        g = [[self._node([*(a + (b - a) * i / nu), h * j / self.nv]) for j in range(self.nv + 1)] for i in range(nu + 1)]
        for i in range(nu + 1):
            for j in range(self.nv + 1):
                for di, dj in ((1, 0), (0, 1)):
                    if i + di <= nu and j + dj <= self.nv:
                        self.nbr[g[i][j]].add(g[i + di][j + dj]); self.nbr[g[i + di][j + dj]].add(g[i][j])
        self.walls.append((name, g, (a, b, h)))

    def point(self, name, wall, along, height):
        """Точка на стене: along — мм от начала стены по нарисованному, height — мм от пола."""
        w = next(x for x in self.walls if x[0] == wall)
        a, b, h = w[2]
        self.pts[name] = (wall, along / np.linalg.norm(b - a), height / h)

    def box(self, name, wall, along, height, w, hgt, d=100, contact='back'):
        """Ровный объект на стене (окно, балка, розетка): левый нижний задний угол в (along, height)."""
        ww = next(x for x in self.walls if x[0] == wall)
        a, b, h = ww[2]; t = (b - a) / np.linalg.norm(b - a); n = np.array([-t[1], t[0]])
        L = np.linalg.norm(b - a)
        base = [a + t * along, a + t * (along + w)]
        c = []
        for zz in (height, height + hgt):
            for p in base:
                for dd in (0, d):
                    q = p - n * dd if True else p
                    c.append(np.array([q[0], q[1], zz]))
        # углы: k = 4*верх + 2*сторона + глубина; приклеена грань касания: задняя (к стене) или верхняя (к потолку)
        glue = [k for k in range(8) if (k % 2 == 0)] if contact == 'back' else [k for k in range(8) if k >= 4]
        self.boxes[name] = dict(c=c, wall=wall, anchor=((along + w / 2) / L, (height + hgt / 2) / h), glue=glue, contact=contact,
                                L=L, h=h, along=along, height=height)

    def drawn(self, ref):
        if isinstance(ref, str) and ref.startswith('box:'):
            _, bn, k = ref.split(':'); return self.boxes[bn]['c'][int(k)]
        return self._interp_pos(self.pts[ref], np.array(self.P))

    def _cell(self, wall, u, v):
        w = next(x for x in self.walls if x[0] == wall); g = w[1]
        nu, nv = len(g) - 1, len(g[0]) - 1
        fu, fv = min(max(u, 0), 1) * nu, min(max(v, 0), 1) * nv
        i, j = min(int(fu), nu - 1), min(int(fv), nv - 1); s, t = fu - i, fv - j
        return [(g[i][j], (1 - s) * (1 - t)), (g[i + 1][j], s * (1 - t)), (g[i + 1][j + 1], s * t), (g[i][j + 1], (1 - s) * t)]

    def _interp_pos(self, loc, X):
        return sum(wt * X[n] for n, wt in self._cell(*loc))


def solve(sc, cfg=None):
    c = {**FIELD, **(cfg or {})}
    P0 = np.array(sc.P); N = len(P0)
    meas = list(sc.meas)
    # уровни: координаты — 0; вектор — 1 + уровень вектора, давшего его источник
    def lvl(m, seen=()):
        if m[0] == 'coord': return 0
        ups = [x for x in meas if x[0] == 'vec' and x[2] == m[1] and x not in seen and x[3] is not None]
        return 1 + max((lvl(x, seen + (m,)) for x in ups), default=0)
    levels = {m: lvl(m) for m in meas}
    pins = []                       # (точка, ось, число)
    for m in meas:
        if m[0] == 'coord' and m[1] in sc.pts: pins.append((m[1], AX[m[2]], m[3]))
    D = np.zeros((N, 3)); log = []
    top = max(levels.values(), default=0)
    for k in range(0, top + 1):
        if k > 0:
            X = P0 + D
            for m in [m for m in meas if levels[m] == k and m[0] == 'vec' and m[3] is not None]:
                _, s, t, L, ax = m
                S = sc._interp_pos(sc.pts[s], X)
                T = sc._interp_pos(sc.pts[t], X).copy()
                for (pn, pa, pv) in pins:          # уже точные оси цели
                    if pn == t: T[pa] = pv
                a = AX[ax]; o = [i for i in range(3) if i != a]
                rest = L ** 2 - sum((T[i] - S[i]) ** 2 for i in o)
                if rest < 0:
                    log.append(f'вектор {s}→{t} {L}: короче, чем расстояние по двум другим осям — не сходится'); continue
                cand = [S[a] + np.sqrt(rest), S[a] - np.sqrt(rest)]
                T[a] = min(cand, key=lambda q: abs(q - T[a]))   # сторона — ближайшая к эскизу
                # источник стоит: его три координаты закрепляются там, где он сейчас
                for i in range(3):
                    if not any(pn == s and pa == i for pn, pa, _ in pins): pins.append((s, i, S[i]))
                pins = [p for p in pins if p[0] != t] + [(t, i, T[i]) for i in range(3)]
        D = field(sc, pins, c)
    X = P0 + D
    # объекты: приклеены к стене (основа не тянется), едут гранями, прилипание
    boxes = place_boxes(sc, X, c)
    return X, boxes, log


def field(sc, pins, c):
    """Поле: смещение D узлов сетки. Линейная задача наименьших квадратов (однозначная, без выворотов)."""
    N = len(sc.P); rows, cols, vals, rhs = [], [], [], []
    r = 0
    def add(entries, value, w):
        nonlocal r
        sw = np.sqrt(w)
        for (n, a, coef) in entries:
            rows.append(r); cols.append(3 * n + a); vals.append(sw * coef)
        rhs.append(sw * value); r += 1
    for _, g, _ in sc.walls:
        nu, nv = len(g) - 1, len(g[0]) - 1
        for i in range(nu + 1):
            for j in range(nv + 1):
                for (di, dj) in ((1, 0), (0, 1)):
                    if 0 <= i - di and i + di <= nu and 0 <= j - dj and j + dj <= nv:
                        for a in range(3):   # изгиб: отклонение от прямой вдоль линии сетки
                            add([(g[i - di][j - dj], a, 1.0), (g[i][j], a, -2.0), (g[i + di][j + dj], a, 1.0)], 0.0, c['bend'])
    for n, nb in sc.nbr.items():
        for a in range(3):
            add([(n, a, 1.0)], 0.0, c['rest'])
        if c['spread'] > 0:
            for m in nb:
                if m > n:
                    for a in range(3): add([(n, a, 1.0), (m, a, -1.0)], 0.0, c['spread'])
    P0 = np.array(sc.P)
    for (pn, a, v) in pins:
        cell = sc._cell(*sc.pts[pn]); x0 = sc._interp_pos(sc.pts[pn], P0)[a]
        add([(n, a, wt) for n, wt in cell], v - x0, c['pin'])
    A = sp.csr_matrix((vals, (rows, cols)), shape=(r, 3 * N)); b = np.array(rhs)
    d = spl.spsolve((A.T @ A).tocsc(), A.T @ b)
    return d.reshape(-1, 3)


def place_boxes(sc, X, c):
    """Объекты после стен: стены уже стоят и не тянутся (направленная приклейка)."""
    if not sc.boxes: return {}
    names = list(sc.boxes); idx = {}
    for bn in names:
        for k in range(8): idx[(bn, k)] = len(idx)
    M = len(idx); rows, cols, vals, rhs = [], [], [], []; r = 0
    def add(entries, value, w):
        nonlocal r
        sw = np.sqrt(w)
        for (key, a, coef) in entries:
            rows.append(r); cols.append(3 * idx[key] + a); vals.append(sw * coef)
        rhs.append(sw * value); r += 1
    P0 = np.array(sc.P)
    edges = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]
    for bn in names:
        bx = sc.boxes[bn]; C0 = bx['c']
        for i, j in edges:
            # грань едет целиком (поперёк ребра смещения равны), а вдоль ребра объект может сменить размер — дороже
            e = C0[j] - C0[i]; e = e / np.linalg.norm(e)
            q = np.cross(e, [0, 0, 1.0]) if abs(e[2]) < 0.9 else np.cross(e, [1.0, 0, 0]); q /= np.linalg.norm(q); p = np.cross(e, q)
            for vec, w in ((e, c['size']), (q, c['box']), (p, c['box'])):
                add([((bn, i), a, vec[a]) for a in range(3)] + [((bn, j), a, -vec[a]) for a in range(3)], 0.0, w)
        # объект держится за основу одной точкой — центром грани касания (основа не тянется: она уже посчитана)
        g = bx['glue']; ctr = np.mean([C0[k] for k in g], axis=0)
        wa, wb, wh = next(x for x in sc.walls if x[0] == bx['wall'])[2]
        L = np.linalg.norm(wb - wa); t = (wb - wa) / L; n2 = np.array([-t[1], t[0]])
        tt, nn, zz = np.array([*t, 0]), np.array([*n2, 0]), np.array([0, 0, 1.0])
        uu = ((ctr[:2] - wa) @ t) / L; vv = ctr[2] / wh
        dmv = lambda u, v: sc._interp_pos((bx['wall'], u, v), X) - sc._interp_pos((bx['wall'], u, v), P0)
        if c['anchor'] == 'edges':
            ue = 0.0 if uu <= 0.5 else 1.0                       # ближайший край стены (поровну — левый)
            ve = 1.0 if bx.get('contact') == 'top' else 0.0       # от пола (приклеенное к потолку — от потолка)
            dw = tt * (tt @ dmv(ue, vv)) + nn * (nn @ dmv(uu, vv)) + zz * (zz @ dmv(uu, ve))
        else:
            dw = dmv(uu, vv)
        for a in range(3): add([((bn, k), a, 1.0 / len(g)) for k in g], dw[a], c['glue'])
        # размер — как нарисован, пока замеры не скажут иначе
    for m in sc.meas:
        if m[0] == 'coord' and str(m[1]).startswith('box:'):
            _, bn, k = m[1].split(':'); a = AX[m[2]]
            add([((bn, int(k)), a, 1.0)], m[3] - sc.boxes[bn]['c'][int(k)][a], c['pin'])
    for _, A_, B_, ax in sc.snaps:
        if A_.startswith('box:') and B_.startswith('box:'):
            a = AX[ax]; ka = A_.split(':'); kb = B_.split(':')
            add([((ka[1], int(ka[2])), a, 1.0), ((kb[1], int(kb[2])), a, -1.0)], 0.0, c['snap'])
    A = sp.csr_matrix((vals, (rows, cols)), shape=(r, 3 * M)); b = np.array(rhs)
    d = spl.spsolve((A.T @ A).tocsc(), A.T @ b).reshape(-1, 3)
    out = {}
    for bn in names:
        out[bn] = np.array([sc.boxes[bn]['c'][k] + d[idx[(bn, k)]] for k in range(8)])
        # поворот вместе со стеной в плане: объект остаётся вплотную к стене
        bx = sc.boxes[bn]; u, v = bx['anchor']; e = 0.02
        p1 = sc._interp_pos((bx['wall'], max(u - e, 0), v), X); p2 = sc._interp_pos((bx['wall'], min(u + e, 1), v), X)
        q1 = sc._interp_pos((bx['wall'], max(u - e, 0), v), P0); q2 = sc._interp_pos((bx['wall'], min(u + e, 1), v), P0)
        th = np.arctan2(*(p2 - p1)[[1, 0]]) - np.arctan2(*(q2 - q1)[[1, 0]])
        R = np.array([[np.cos(th), -np.sin(th), 0], [np.sin(th), np.cos(th), 0], [0, 0, 1]])
        ctr = out[bn].mean(0); out[bn] = (out[bn] - ctr) @ R.T + ctr
    return out


def where(sc, X, name):
    return sc._interp_pos(sc.pts[name], X)
