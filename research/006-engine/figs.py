"""Рисунки к архитектуре движка: чертёж (серым) и результат пересчёта (цветом), изометрия в системе лазера."""
import json, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

here = os.path.dirname(os.path.abspath(__file__))
data = json.load(open(os.path.join(here, 'figs.json')))
fig = plt.figure(figsize=(14, 11))
for k, sc in enumerate(data):
    ax = fig.add_subplot(2, 2, k + 1, projection='3d')
    # оси экрана: x = g, y = −b (лазер внизу картинки, фронт вверху), z = h
    T = lambda p: (p[1], -p[0], p[2])
    for f in sc['before']['faces']:
        P = [T(p) for p in f['loop']]
        ax.add_collection3d(Poly3DCollection([P], facecolor='none', edgecolor='#b0b0b0', linewidths=0.8, linestyles='--'))
    for f in sc['after']['faces']:
        P = [T(p) for p in f['loop']]
        col = '#e8833a' if f['obj'] else '#4a90d9'
        ax.add_collection3d(Poly3DCollection([P], facecolor=col, alpha=0.18 if not f['obj'] else 0.45, edgecolor=col, linewidths=1.0))
    for p in sc['pins']:
        q = T(json.loads(p)); ax.scatter(*q, color='#c0392b', s=18)
    pts = [T(p) for f in sc['before']['faces'] + sc['after']['faces'] for p in f['loop']]
    for i, lab in enumerate('xyz'):
        lo = min(p[i] for p in pts); hi = max(p[i] for p in pts); mid = (lo + hi) / 2; span = max(max(q[j] for q in pts) - min(q[j] for q in pts) for j in range(3)) / 2
        getattr(ax, f'set_{lab}lim')(mid - span, mid + span)
    ax.set_xlabel('g'); ax.set_ylabel('−b'); ax.set_zlabel('h')
    ax.view_init(elev=22, azim=-62)
    ax.set_title(sc['title'], fontsize=10)
fig.text(0.5, 0.01, 'Пунктир — чертёж до пересчёта; синие грани — после; оранжевые — ровные объекты; красные точки — замеренные', ha='center', fontsize=10)
plt.tight_layout(rect=(0, 0.03, 1, 1))
plt.savefig(os.path.join(here, 'fig_engine.png'), dpi=110)
print('ok')
