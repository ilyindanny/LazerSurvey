// «Линия»: касание ставит узел, следующее — узел с линией к предыдущему (решение 047). Как встаёт точка — общее
// прилипание приложения; что рисуешь — то и выбрано.
import { fromView } from '../../engine/view.ts';
import type { App } from '../app.ts';
import type { Snap } from '../snap.ts';
import type { Tool } from './tool.ts';

export const lineTool: Tool = {
  id: 'line',
  name: 'Линия',
  hint: app => (app.chain ? 'Касание или длина — следующий узел' : 'Касание — первый узел линии'),
  click(app: App, x: number, y: number) { const s = app.stepAt(x, y); if (s) lineTool.at(app, s); },
  /** Следующий узел цепочки — там, куда показали курсором или куда легла набранная длина. */
  at(app: App, s: Snap) {
    if (!app.chain) { app.startChain(s); return; }
    if (s.node && s.node === app.chain.node) { app.endChain(); return; }
    const f = app.frame(), ch = app.chain; let b = '', lid = '';
    const done = app.change(() => {
      const a = ch.node ?? app.sc.node(fromView(f, ch.q));
      b = s.node ?? app.sc.node(fromView(f, s.q));
      if (a === b) return false;                                      // в ту же точку — отрезка нет
      lid = app.sc.line(a, b);
      if (!ch.first) ch.first = a;
    });
    if (!done) return;
    app.sel.add(`l:${lid}`);                                          // что рисуешь — то и выбрано
    const closed = b === ch.first && ch.count >= 1;                   // замкнули — обход выбран, его можно затянуть
    app.nextStep(closed ? null : { node: b, q: s.q, first: ch.first, count: ch.count + 1, lines: [...ch.lines, lid] });
    app.render();
  },
};
