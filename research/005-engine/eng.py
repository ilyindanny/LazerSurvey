"""Прототип движка (этап 1, разведка). Эскиз = узлы и рёбра; ввод замера правит эскиз; поле = как едет остальное.

Энергия (метод наименьших квадратов):
  форма   — ячейки ARAP: для каждой ячейки рёбра стараются остаться такими, как в текущем эскизе, с точностью до поворота ячейки;
  место   — слабое притяжение узла к текущему положению (минимум перемен);
  замеры  — координата узла от луча; длина вектора между двумя узлами (любой угол).
Все веса — в cfg: это и есть «настройки поля».
"""
import numpy as np
from scipy.optimize import least_squares

DEFAULT = dict(
    w_meas=1e4,      # замер сильнее всего (почти жёстко)
    w_place=1e-3,    # остаться на месте — слабее формы
    w_ring=1.0,      # гладкость линий: ячейка вокруг каждого узла (изгиб в узле)
    w_body=1.0,      # тело целиком (кубик, балка): одна ячейка на все рёбра тела
    kink=0.02,       # в измеренном узле линия может ломаться: вес его ячейки × kink
    src_fixed=False, # вектор двигает только цель (источник берётся как константа, внешние итерации)
    w_turn=0.0,      # поворот ячейки стоит дороже сдвига: сначала едет, потом поворачивается, потом гнётся
    rest='current',  # форма: 'current' — какая сейчас (правится вместе с эскизом), 'drawn' — какая нарисована
)


class Scene:
    def __init__(self, dim=2):
        self.dim = dim
        self.pos = {}        # узел -> текущее положение (эскиз, который правится)
        self.edges = set()   # рёбра рисунка
        self.bodies = []     # (имя, [узлы]) — жёсткие тела (кубик, балка)
        self.meas = []       # замеры: ('coord', n, axis, v) | ('dist', a, b, L)
        self.drawn = {}      # форма, как нарисована в режиме архитектуры (меняется только там)

    def node(self, n, *xy):
        self.pos[n] = np.array(xy, float)
        self.drawn[n] = np.array(xy, float)

    def line(self, *ns):
        for a, b in zip(ns, ns[1:]):
            self.edges.add(tuple(sorted((a, b))))

    def body(self, name, ns, closed=True):
        self.bodies.append((name, list(ns)))
        seq = list(ns) + ([ns[0]] if closed else [])
        self.line(*seq)

    def copy(self):
        s = Scene(self.dim)
        s.pos = {k: v.copy() for k, v in self.pos.items()}
        s.edges = set(self.edges); s.bodies = list(self.bodies); s.meas = list(self.meas)
        s.drawn = {k: v.copy() for k, v in self.drawn.items()}
        return s


def rot(t):
    c, s = np.cos(t), np.sin(t)
    return np.array([[c, -s], [s, c]])


def cells(sc, cfg):
    """Ячейки формы: кольцо вокруг каждого узла + по ячейке на тело. Возвращает (вес, [(i,j)])."""
    nbr = {n: [] for n in sc.pos}
    for a, b in sc.edges:
        nbr[a].append((a, b)); nbr[b].append((a, b))
    measured = {m[1] for m in sc.meas if m[0] == 'coord'} | {m[2] for m in sc.meas if m[0] == 'dist'}
    out = []
    for n, es in nbr.items():
        if len(es) >= 2:
            w = cfg['w_ring'] * (cfg['kink'] if n in measured else 1.0)
            out.append((w, es))
    for _, ns in sc.bodies:
        es = [(a, b) for i, a in enumerate(ns) for b in ns[i + 1:]]  # все пары: форма тела целиком
        out.append((cfg['w_body'], es))
    return out


def solve(sc, cfg=None, iters=30):
    """Один Enter: найти новое положение узлов, правя текущий эскиз минимально. Возвращает новую сцену."""
    cfg = {**DEFAULT, **(cfg or {})}
    names = list(sc.pos)
    idx = {n: i for i, n in enumerate(names)}
    S = np.array([sc.pos[n] for n in names])
    F = np.array([sc.drawn[n] for n in names]) if cfg['rest'] == 'drawn' else S  # форма-образец
    cl = cells(sc, cfg)
    nP = S.size
    src_const = {}

    def unpack(x):
        return x[:nP].reshape(-1, 2), x[nP:]

    def res(x):
        P, th = unpack(x)
        r = []
        for k, (w, es) in enumerate(cl):
            R = rot(th[k]); sw = np.sqrt(w)
            for a, b in es:
                ia, ib = idx[a], idx[b]
                r.extend(sw * ((P[ib] - P[ia]) - R @ (F[ib] - F[ia])))
        r.extend(np.sqrt(cfg['w_place']) * (P - S).ravel())
        if cfg['w_turn'] > 0:
            # поворот относительно нынешнего положения ячейки: угол формы-образца к текущему
            r.extend(np.sqrt(cfg['w_turn']) * (th - th0))
        sm = np.sqrt(cfg['w_meas'])
        for m in sc.meas:
            if m[0] == 'coord':
                _, n, ax, v = m
                r.append(sm * (P[idx[n], ax] - v))
            else:
                _, a, b, L = m
                pa = src_const.get(a, P[idx[a]]) if cfg['src_fixed'] else P[idx[a]]
                r.append(sm * (np.linalg.norm(P[idx[b]] - pa) - L))
        return np.array(r)

    # текущий угол каждой ячейки относительно формы-образца (чтобы штрафовать только новый поворот)
    th0 = np.zeros(len(cl))
    for k, (w, es) in enumerate(cl):
        num = den = 0.0
        for a, b in es:
            u = F[idx[b]] - F[idx[a]]; v = S[idx[b]] - S[idx[a]]
            num += u[0] * v[1] - u[1] * v[0]; den += u @ v
        th0[k] = np.arctan2(num, den)
    x = np.concatenate([S.ravel(), th0.copy()])
    loops = iters if cfg['src_fixed'] else 1
    for _ in range(loops):
        P, _ = unpack(x)
        prev = P.copy()
        for m in sc.meas:
            if m[0] == 'dist':
                src_const[m[1]] = P[idx[m[1]]].copy()
        x = least_squares(res, x, method='lm' if len(res(x)) >= len(x) else 'trf', xtol=1e-12, ftol=1e-12, max_nfev=4000).x
        if cfg['src_fixed'] and np.abs(unpack(x)[0] - prev).max() < 1e-6:
            break
    P, _ = unpack(x)
    out = sc.copy()
    for n in names:
        out.pos[n] = P[idx[n]].copy()
    return out


def enter(sc, m, cfg=None):
    """Ввести замер (Enter): добавить его к живым замерам и поправить эскиз."""
    s = sc.copy()
    # повторный ввод той же величины заменяет прежний
    key = m[:3] if m[0] == 'coord' else m[:3]
    s.meas = [x for x in s.meas if x[:3] != key] + [m]
    return solve(s, cfg)


# ---------- нынешнее поле программы (для сравнения): линейная RBF + аффинная часть, <4 опор — средний сдвиг ----------
def rbf_field(sketch_pins, real_pins):
    sk = np.asarray(sketch_pins, float); rl = np.asarray(real_pins, float)
    n = len(sk)
    if n < 4:
        sh = (rl - sk).mean(0) if n else np.zeros(sk.shape[1] if n else 3)
        return lambda p: np.asarray(p, float) + sh
    d = sk.shape[1]
    A = np.zeros((n + d + 1, n + d + 1))
    for i in range(n):
        for j in range(n):
            A[i, j] = np.linalg.norm(sk[i] - sk[j])
        A[i, i] += 1e-6
        A[i, n] = A[n, i] = 1
        A[i, n + 1:] = sk[i]; A[n + 1:, i] = sk[i]
    W = np.linalg.lstsq(A, np.vstack([rl, np.zeros((d + 1, d))]), rcond=None)[0]
    def ev(p):
        p = np.asarray(p, float)
        return W[n] + p @ W[n + 1:] + sum(W[i] * np.linalg.norm(p - sk[i]) for i in range(n))
    return ev
