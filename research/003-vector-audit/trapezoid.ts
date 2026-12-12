// Аудит вектора: трапеция со скриншота автора 2026-12-12. Кто кому задаёт.
import { Doc } from '../../src/core/doc.ts';
const d = new Doc({ verticalHeights: [100, 1000, 2000], singleHeight: 1000 });
d.addWall([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1250, y: 1000 }, { x: 0, y: 1000 }, { x: 0, y: 0 }]);
d.setLaser({ x: 2000, y: 700, theta: 0 });
const TL = d.addPointMarker({ x: 0, y: 0 }, 'both');
const TR = d.addPointMarker({ x: 1000, y: 0 }, 'both');
const BL = d.addPointMarker({ x: 0, y: 1000 }, 'both');
const BR = d.addPointMarker({ x: 1250, y: 1000 }, 'green');
const p = (m: any) => m.pointIds[0];
const name = new Map([[p(TL), 'TL'], [p(TR), 'TR'], [p(BL), 'BL'], [p(BR), 'BR']]);
const dump = (title: string) => {
  console.log('\n== ' + title);
  const s = d.model.solve();
  for (const [pid, n] of name) {
    const r = s.get(pid)!;
    const row = (['b', 'g'] as const).map(a => {
      const src = (d.model as any).sourceOf ? (d.model as any).sourceOf(pid, a) : d.model.points.get(pid)!.axes[a].source;
      const sv = src ? (src.kind === 'vector' ? `vec ${[...d.model.vectors.values()].find(v=>v.id===src.vector)?.from && name.get(d.model.vectors.get(src.vector)!.from)}→${name.get(d.model.vectors.get(src.vector)!.to)}` : src.kind) : 'поле';
      return `${a}=${r[a].value.toFixed(0)} [${sv}] req=${d.model.points.get(pid)!.axes[a].request} checks=${r[a].checks?.length ?? '?'}`;
    });
    console.log(n, row.join(' | '));
  }
};
// автор: углы TL по лучам
d.setCell({ point: p(TL), axis: 'b' }, 700); d.setCell({ point: p(TL), axis: 'g' }, 2000);
dump('TL задан от лучей');
const v1 = d.addVectorFrom(TL.id, { marker: TR.id }, 'g', 1).vectors[0]!;
d.model.setVectorLength(v1.id, 1000);
dump('вектор TL→TR 1000 (зелёный)');
d.setCell({ point: p(TR), axis: 'b' }, 100); d.setCell({ point: p(TR), axis: 'g' }, 1050);
dump('у TR свои числа 100 · 1050');
const v2 = d.addVectorFrom(TL.id, { marker: BL.id }, 'b', -1).vectors[0]!;
d.model.setVectorLength(v2.id, 600);
dump('вектор TL→BL 600 вдоль левой стены');
d.setCell({ point: p(BL), axis: 'b' }, 700); d.setCell({ point: p(BL), axis: 'g' }, 50);
dump('у BL свои числа 700 · 50');
const v3 = d.addVectorFrom(BL.id, { marker: BR.id }, 'g', 1).vectors[0]!;
d.model.setVectorLength(v3.id, 1200);
dump('вектор BL→BR 1200');
d.setCell({ point: p(BR), axis: 'g' }, 1250);
dump('у BR своё 1250');
