import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from eng2 import *
import t2, t_cube as T
plt.rcParams.update({'font.size': 9, 'axes.titlesize': 10})
G, K, R = '#b9b9b9', '#1d1d1f', '#c0392b'
def draw(ax, sc, col, lw=1.6, ls='-', pos=None, z=2):
    P = pos or sc.pos
    for a, b in sc.edges: ax.plot(*zip(P[a], P[b]), color=col, lw=lw, ls=ls, zorder=z)
    for _, ns in getattr(sc, 'boxes', []):
        q = [P[n] for n in ns] + [P[ns[0]]]; ax.plot(*zip(*q), color=col, lw=lw, ls=ls, zorder=z)
def laser(ax, p=(0, 0), deg=0, col=R):
    ax.plot(*p, marker='+', ms=12, mew=2, color=col, zorder=5)
def wall():
    s = Scene(); s.node('A', -1000, 100); s.node('M', 0, 100); s.node('B', 1000, 100); s.line('A', 'M', 'B'); return s

# 1. стена: мир лазера и вид автора
fig, axs = plt.subplots(2, 3, figsize=(11, 5.2))
s = wall(); steps = [('coord','A',1,200), ('coord','B',1,500), ('coord','M',1,360)]
import t_view
for i, m in enumerate(steps):
    s = enter_lv(s, m); v, deg = t_view.view(s)
    ax = axs[0, i]; draw(ax, s, G, pos=s.drawn); draw(ax, s, K); laser(ax)
    ax.set_title(f'мир лазера: {m[1]} = {m[3]}'); ax.set_aspect('equal'); ax.set_ylim(-350, 650); ax.set_xlim(-1200, 1200)
    ax = axs[1, i]; draw(ax, s, G, pos=s.drawn); draw(ax, s, K, pos={k: v(p) for k, p in s.pos.items()}); laser(ax, v([0, 0]))
    ax.set_title(f'экран автора (ноль слева): лазер {deg:+.1f}°'); ax.set_aspect('equal'); ax.set_ylim(-350, 650); ax.set_xlim(-1200, 1200)
for ax in axs.flat: ax.grid(alpha=.25)
fig.suptitle('Стена 2 м, лазер в 100 мм. Серое — как нарисовано, чёрное — после ввода. Крест — лазер.')
fig.tight_layout(); fig.savefig('fig1_wall.png', dpi=110)

# 2. центр раньше края: нынешнее поле против прототипа; ошибка 5000 → 500
fig, axs = plt.subplots(1, 3, figsize=(11, 3))
s = enter_lv(enter_lv(wall(), ('coord','A',1,100)), ('coord','M',1,150))
rb = rbf_field = None
ax = axs[0]; draw(ax, s, G, pos=s.drawn); draw(ax, s, K)
ax.plot([-1000, 0, 1000], [100, 150, 125], color='#2e86de', lw=1.4, ls='--')
ax.set_title('левый 100, центр 150 → правый\nпрототип 200 (продолжение), нынешнее поле 125 (синим)')
t = wall()
for m in [('coord','A',1,100), ('coord','B',1,5000), ('coord','B',1,500)]: t = enter_lv(t, m)
ax = axs[1]; draw(ax, t, G, pos=t.drawn); draw(ax, t, K); ax.set_title('5000 по ошибке, потом 500:\nформа держится «как нарисовано» — след стёрся')
u = wall()
for m in [('coord','A',1,100), ('coord','B',1,5000), ('coord','B',1,500)]: u = enter(u, m, {'w': 0})
import eng
e = eng.Scene(); [e.node(n, *p) for n, p in [('A', (-1000, 100)), ('M', (0, 100)), ('B', (1000, 100))]]; e.line('A', 'M', 'B')
for m in [('coord','A',1,100), ('coord','B',1,5000), ('coord','B',1,500)]: e = eng.enter(e, m, {'w_turn': 1e6, 'rest': 'current', 'kink': 1.0, 'w_ring': 1e5, 'w_body': 1e5, 'w_meas': 1e9})
ax = axs[2]; ax.plot([-1000, 0, 1000], [100, 100, 100], color=G); ax.plot(*zip(e.pos['A'], e.pos['M'], e.pos['B']), color=K, lw=1.6)
ax.set_title('то же, если форма = «какая сейчас»:\nстена осталась растянутой (−2400…2400)')
for ax in axs: ax.set_aspect('equal'); ax.grid(alpha=.25); ax.set_ylim(-100, 650)
axs[2].set_xlim(-2600, 2600)
fig.tight_layout(); fig.savefig('fig2_wall.png', dpi=110)

# 3. ниша: ортогональный и косой вектор; кубик; балка
fig, axs = plt.subplots(1, 4, figsize=(13, 3.6))
def niche_o():
    s = Scene()
    for n, x, y in [('L1', -1000, 300), ('PL', -1000, 700), ('L0', -1000, 1000), ('F', 0, 1000), ('R0', 1000, 1000), ('PR', 1000, 700), ('R1', 1000, 300)]:
        s.node(n, x, y)
    s.line('L1', 'PL', 'L0', 'F', 'R0', 'PR', 'R1'); return s
n0 = t2.niche(); s = niche_o()
for m in [('coord','PL',0,-1050), ('coord','F',1,1000), ('dist','PL','PR',2200)]: s = enter_lv(s, m)
ax = axs[0]; draw(ax, s, G, pos=s.drawn); draw(ax, s, K); ax.plot(*zip(s.pos['PL'], s.pos['PR']), color=R, lw=1.2); laser(ax)
ax.set_title('ниша: вектор 2200 (нарисовано 2000)\nправая стена уехала целиком, фронт растянулся')
d = n0
for m in [('coord','PL',0,-1050), ('coord','F',1,1000), ('coord','PR',0,1100), ('dist','PL','PR',2160)]: d = enter_lv(d, m)
ax = axs[1]; draw(ax, d, G, pos=d.drawn); draw(ax, d, K); ax.plot(*zip(d.pos['PL'], d.pos['PR']), color=R, lw=1.2); laser(ax)
ax.set_title('косой: правая по лучу 1100, вектор 2160\nточка доехала вдоль стены (та же формула)')
c = enter_lv(enter_lv(T.front(), ('coord','c0',0,350)), ('coord','c1',0,700))
ax = axs[2]; draw(ax, c, G, pos=c.drawn); draw(ax, c, K); ax.set_title('кубик: 350 — съехал целиком,\nпотом 700 — ушла правая грань')
g = enter_lv(T.front(), ('coord','b0',1,1700)); h = enter(T.front(), ('coord','b0',1,1700), {'parent_fixed': False})
ax = axs[3]; draw(ax, g, G, pos=g.drawn); draw(ax, h, '#e67e22', lw=1, ls='--'); draw(ax, g, K)
ax.set_title('балка: низ 1700. Чёрное — основа не тянется;\nоранжевым — если ребёнок тянет стену')
for ax in axs: ax.set_aspect('equal'); ax.grid(alpha=.25)
fig.tight_layout(); fig.savefig('fig3_cases.png', dpi=110)
print('ok')
