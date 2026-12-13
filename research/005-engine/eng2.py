"""Прототип 2: форма как набор понятных цен — длина ребра, угол в узле, поворот ребра, сдвиг узла; тела жёсткие.
Ввод замера правит эскиз (минимальная цена перемен); форма-образец — как нарисована (меняется только в архитектуре).
"""
import numpy as np
from scipy.optimize import least_squares

FIELD = dict(
    meas=1e9,     # замер: почти жёстко
    length=1.0,   # растянуть или сжать ребро (мм²): длины нарисованы на глаз — дёшево
    angle=1e7,    # изменить угол в узле (рад²): углы нарисованы намеренно — дорого
    turn=1e5,     # повернуть ребро относительно нынешнего положения (рад²): поворот дороже сдвига
    shift=1e-3,   # сдвинуть узел с нынешнего места (мм²): дешевле всего
    body=1e6,     # жёсткое тело (кубик, балка): все попарные расстояния (мм²)
    size=1e2,     # ровный объект меняет размер (мм²): дороже растяжения стены, дешевле изгиба
    glue=1e6,     # приклеенное держит место на грани родителя (мм²)
    src_fixed=True,  # вектор двигает цель, источник стоит (берётся как есть, внешние итерации)
    parent_fixed=True,  # приклеенное не тянет основу
)


def ang(v):
    return np.arctan2(v[1], v[0])


def wrap(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


class Scene:
    def __init__(self):
        self.pos, self.drawn, self.edges, self.bodies, self.meas = {}, {}, [], [], []

    def node(self, n, x, y):
        self.pos[n] = np.array([x, y], float); self.drawn[n] = self.pos[n].copy()

    def line(self, *ns):
        for a, b in zip(ns, ns[1:]):
            if (a, b) not in self.edges and (b, a) not in self.edges:
                self.edges.append((a, b))

    def body(self, name, ns):
        self.bodies.append((name, list(ns))); self.line(*ns, ns[0])

    def box(self, name, ns):
        """Ровный объект (кубик): 4 угла в плоскости вида — центр, поворот, ширина, высота. Помнит параметры."""
        self.boxes = getattr(self, 'boxes', []) + [(name, list(ns))]

    def glue(self, child, parent_edge):
        """Приклеен к грани: узел ребёнка держит своё место относительно ребра родителя (как нарисовано)."""
        self.glues = getattr(self, 'glues', []) + [(child, parent_edge)]

    def copy(self):
        s = Scene()
        s.pos = {k: v.copy() for k, v in self.pos.items()}; s.drawn = {k: v.copy() for k, v in self.drawn.items()}
        s.edges = list(self.edges); s.bodies = list(self.bodies); s.meas = list(self.meas)
        s.boxes = list(getattr(self, 'boxes', [])); s.glues = list(getattr(self, 'glues', []))
        return s


def solve(sc, cfg=None, iters=40):
    c = {**FIELD, **(cfg or {})}
    names = list(sc.pos); idx = {n: i for i, n in enumerate(names)}
    S = np.array([sc.pos[n] for n in names]); D = np.array([sc.drawn[n] for n in names])
    E = [(idx[a], idx[b]) for a, b in sc.edges]
    # углы в узлах: пары рёбер, сходящихся в узле
    inc = {i: [] for i in range(len(names))}
    for k, (a, b) in enumerate(E):
        inc[a].append((k, b)); inc[b].append((k, a))
    corners = []
    for i, lst in inc.items():
        for u in range(len(lst)):
            for v in range(u + 1, len(lst)):
                j1, j2 = lst[u][1], lst[v][1]
                corners.append((i, j1, j2, wrap(ang(D[j2] - D[i]) - ang(D[j1] - D[i]))))
    pairs = []
    for _, ns in sc.bodies:
        ii = [idx[n] for n in ns]
        pairs += [(a, b, np.linalg.norm(D[a] - D[b])) for k, a in enumerate(ii) for b in ii[k + 1:]]
    src = {}; gfix = {}
    sq = {k: np.sqrt(v) for k, v in c.items() if isinstance(v, float)}
    boxes = []
    for _, ns in getattr(sc, 'boxes', []):
        ii = [idx[n] for n in ns]
        Dc, Sc = D[ii], S[ii]
        w0, h0 = np.linalg.norm(Dc[1] - Dc[0]), np.linalg.norm(Dc[3] - Dc[0])
        th_s = ang(Sc[1] - Sc[0])
        boxes.append((ii, w0, h0, Sc.mean(0), th_s, np.linalg.norm(Sc[1] - Sc[0]), np.linalg.norm(Sc[3] - Sc[0])))
    glues = []
    for ch, (pa, pb) in getattr(sc, 'glues', []):
        i, a, b = idx[ch], idx[pa], idx[pb]
        e = D[b] - D[a]; t = (D[i] - D[a]) @ e / (e @ e); nrm = np.array([-e[1], e[0]]) / np.linalg.norm(e)
        glues.append((i, a, b, t, (D[i] - D[a]) @ nrm))
    nb = 5 * len(boxes)

    def res(x):
        P = x[:x.size - nb].reshape(-1, 2); r = []
        for k, (ii, w0, h0, c0, th0, ws, hs) in enumerate(boxes):
            cx, cy, th, w, h = x[x.size - nb + 5 * k: x.size - nb + 5 * k + 5]
            u = np.array([np.cos(th), np.sin(th)]); v = np.array([-np.sin(th), np.cos(th)])
            bc = [np.array([cx, cy]) + sx * w / 2 * u + sy * h / 2 * v for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
            for j, q in zip(ii, bc):
                r.extend(sq['body'] * (P[j] - q))           # углы — строго по параметрам: грани ездят целиком
            r.append(sq['size'] * (w - w0)); r.append(sq['size'] * (h - h0))   # размер, как нарисован
            r.append(sq['turn'] * wrap(th - th0))
        for i, a, b, t, d in glues:
            # приклейка направленная: родитель держит ребёнка, ребёнок родителя не тянет
            pa_, pb_ = (gfix[a], gfix[b]) if c['parent_fixed'] and a in gfix else (P[a], P[b])
            e = pb_ - pa_; nrm = np.array([-e[1], e[0]]) / np.linalg.norm(e)
            r.extend(sq['glue'] * (P[i] - (pa_ + t * e + d * nrm)))
            continue

        for a, b in E:
            L0 = np.linalg.norm(D[b] - D[a]); r.append(sq['length'] * (np.linalg.norm(P[b] - P[a]) - L0))
            r.append(sq['turn'] * wrap(ang(P[b] - P[a]) - ang(S[b] - S[a])))
        for i, j1, j2, a0 in corners:
            r.append(sq['angle'] * wrap(ang(P[j2] - P[i]) - ang(P[j1] - P[i]) - a0))
        for a, b, L0 in pairs:
            r.append(sq['body'] * (np.linalg.norm(P[b] - P[a]) - L0))
        r.extend(sq['shift'] * (P - S).ravel())
        for m in sc.meas:
            if m[0] == 'coord':
                r.append(sq['meas'] * (P[idx[m[1]], m[2]] - m[3]))
            elif m[0] == 'pin':
                r.extend(sq['meas'] * (P[idx[m[1]]] - m[2]))
            else:
                a, b, L = idx[m[1]], idx[m[2]], m[3]
                pa = src[a] if (c['src_fixed'] and a in src) else P[a]
                r.append(sq['meas'] * (np.linalg.norm(P[b] - pa) - L))
        return np.array(r)

    xb = []
    for ii, w0, h0, c0, th0, ws, hs in boxes:
        xb += [c0[0], c0[1], th0, ws, hs]
    x = np.concatenate([S.ravel(), np.array(xb, float)])
    for _ in range(iters if (c['src_fixed'] or c['parent_fixed']) else 1):
        P = x[:x.size - nb].reshape(-1, 2); prev = P.copy()
        for m in sc.meas:
            if m[0] == 'dist':
                src[idx[m[1]]] = P[idx[m[1]]].copy()
        for i, a, b, t, d in glues:
            gfix[a] = P[a].copy(); gfix[b] = P[b].copy()
        x = least_squares(res, x, method='trf', xtol=1e-13, ftol=1e-13, gtol=1e-13, max_nfev=3000, x_scale='jac').x
        if np.abs(x[:x.size - nb].reshape(-1, 2) - prev).max() < 1e-4:
            break
    out = sc.copy()
    for n in names:
        out.pos[n] = x[:x.size - nb].reshape(-1, 2)[idx[n]].copy()
    return out


def enter(sc, m, cfg=None):
    s = sc.copy(); s.meas = [x for x in s.meas if x[:3] != m[:3]] + [m]
    return solve(s, cfg)


def levels(sc):
    """Уровни зависимости: координаты — 0; вектор — на единицу выше того, что задаёт его источник; приклеенное — выше основы."""
    lvl = {}
    def node_level(n, seen=()):
        best = 0
        for m in sc.meas:
            if m[0] == 'dist' and m[2] == n and m not in seen:
                best = max(best, 1 + node_level(m[1], seen + (m,)))
        return best
    for m in sc.meas:
        lvl[m] = 0 if m[0] == 'coord' else 1 + node_level(m[1])
    return lvl


def solve_lv(sc, cfg=None):
    """Решение по уровням: на уровне k источники векторов уровня k и основы приклеенного закреплены там, где их поставил уровень k-1."""
    c = {**(cfg or {}), 'src_fixed': False, 'parent_fixed': False}
    lv = levels(sc); top = max(lv.values(), default=0)
    glues = getattr(sc, 'glues', [])
    cur = sc
    # уровень 0: без векторов и без приклеек (дети свободны), только координаты
    base = sc.copy(); base.meas = [m for m in sc.meas if lv[m] == 0]; base.glues = []
    cur = solve(base, c)
    for k in range(1, top + 2):
        st = sc.copy(); st.pos = {n: v.copy() for n, v in cur.pos.items()}
        st.meas = [m for m in sc.meas if lv[m] <= k]
        pins = {m[1] for m in sc.meas if m[0] == 'dist' and lv[m] == k}
        if k == 1:
            pins |= {n for _, (a, b) in glues for n in (a, b)}
        st.glues = glues if k >= 1 else []
        st.meas += [('pin', n, cur.pos[n].copy()) for n in pins]
        cur = solve(st, c)
    out = sc.copy(); out.pos = cur.pos
    return out


def enter_lv(sc, m, cfg=None):
    s = sc.copy(); s.meas = [x for x in s.meas if x[:3] != m[:3]] + [m]
    return solve_lv(s, cfg)
