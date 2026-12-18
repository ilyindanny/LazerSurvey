// Верхние кнопки и правое меню: подсказка, где курсор, вид; поля; что выбрано; «Затянуть»; калькулятор; низ меню.
import { horizonAboveFoot } from '../engine/laser.ts';
import { FLAT_MM, flatness } from '../engine/scene.ts';
import { toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { fmtNum } from './field.ts';
import type { Field } from './numbers.ts';
import { LASER_KEY } from './snap.ts';
import { TOOLS } from './tools/index.ts';

const mm = (v: number) => String(Math.round(v));
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Panel {
  constructor(private app: App) {}

  renderTop(): void {
    const tb = (label: string, on: boolean, act: string, extra = '') => `<button class="tb${on ? ' on' : ''}" data-act="${act}" ${extra}>${label}</button>`;
    // самая левая — «Архитектура» (решение 020): нажата — её инструменты; отжата — образмерка (её инструменты — дальше)
    const w = this.app.where();                                     // объект и зона (шаг Б): касание — их список, файл
    this.app.top.innerHTML = tb(`${esc(w.object.name)} · ${esc(w.zone.name)}`, this.app.files, 'files', 'title="Объекты и зоны, сохранить и открыть файл"') + '<span class="sep"></span>' +
      tb('Архитектура', this.app.arch, 'arch', 'title="Нажата — стены, линии и лазер; отжата — образмерка"') +
      (this.app.arch ? TOOLS.map(t => tb(t.name, this.app.tool === t.id, 'tool', `data-tool="${t.id}"`)).join('') : '') + '<span class="sep"></span>' +
      tb('Орто', !!this.app.views.shown(), 'ortho', 'title="Выбрано — прямо на выбранное, с той стороны, откуда выбрал; иначе — ближайший прямой вид"') + tb('3D', !this.app.views.shown(), 'view3d') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', false, 'dxf');
  }

  renderMenu(): void {
    if (this.app.files) { this.app.menu.innerHTML = this.filesHtml(); return; }
    const info: string[] = [], tool = this.app.current();
    if (this.app.notice) info.push(`<div class="notice">${this.app.notice}</div>`);
    else if (tool && this.app.held.has('len')) info.push(`<div>Длина ${fmtNum(this.app.held.get('len')!)} держит отрезок — покажи, куда: касание или Enter</div>`);
    else if (tool) info.push(`<div>${tool.hint(this.app)}</div>`);
    else if (!this.app.arch) info.push(`<div class="m">Образмерка: касание по точке — её числа от лучей лазера, Enter — пересчёт, стёр число — замер снят, «Удалить» — все замеры точки; по стене — выбрать её для «Орто»${!this.app.views.shown() ? ', повести — повернуть' : ''}. Чертёж и лазер правятся в «Архитектуре»</div>`);
    else info.push(`<div class="m">${!this.app.views.shown() ? 'Повести — повернуть; касание — выделить' : 'Касание — выделить; повести — рамка'}${this.app.parts().nodes.size ? ', ручки выбранного тянутся' : ''}</div>`);
    if (this.app.snap) { const q = this.app.snap.q; info.push(`<div class="m">вдоль ${mm(q[0])} · вглубь ${mm(-q[1])} · высота ${mm(q[2])}</div>`); }
    info.push(`<div class="m">${this.app.views.lookName()}</div>`);
    const cy = this.app.cycleInfo();                               // наложенное под курсором: касание ещё раз — следующее
    if (cy) info.push(`<div class="m">Здесь ${cy.n} одно под другим: взято ${cy.i + 1}-е, коснись ещё раз — следующее</div>`);
    const fields = this.app.numbers.fields(); const byKey = new Map(fields.map(x => [x.key, x]));
    const fld = (key: string) => this.fieldHtml(byKey.get(key)!);
    const props: string[] = [];
    if (byKey.has('len')) props.push(fld('len'));
    if (byKey.has('wallh')) props.push(fld('wallh'));
    if (byKey.has('fov')) props.push(fld('fov'));
    const faces = this.app.selIds('f'), nodes = this.app.selIds('n'), lines = this.app.selIds('l');
    const hdr = (t: string) => props.push(`<div class="hdr"><span class="lbl">${t}</span></div>`);
    const one = nodes.length + lines.length + faces.length === 1;
    if (this.app.sel.has(LASER_KEY)) {                              // лазер (research/016-laser): как стоит — только сведения; как двигать
      const L = this.app.laserInfo(); hdr('Лазер');
      props.push(`<div class="m">стоит на ${mm(L.h - horizonAboveFoot())} · горизонт на ${mm(L.h)} (от пола чертежа) · повёрнут на ${fmtNum(Math.round(L.deg * 10) / 10)}°</div>`);
      props.push('<div class="m">Корпус тянуть — переедет (липнет дном); на виде сверху синий или зелёный луч тянуть — повернётся; спереди или сбоку — выше или ниже</div>');
    }
    if (one && nodes.length) hdr(this.app.arch ? 'Узел' : 'Точка');
    for (const k of ['m0', 'm1', 'm2']) if (byKey.has(k)) props.push(fld(k));   // числа точки (066)
    else if (one && lines.length) hdr('Линия');
    else if (one && faces.length) {
      const w = this.app.wallOfFace(faces[0]!), fr = this.app.frame(), dev = flatness(this.app.sc.faces.get(faces[0]!)!.loop.map(id => toView(fr, this.app.sc.p(id))));
      const bent = dev > FLAT_MM ? ` — не плоская: угол отходит на ${fmtNum(dev)} мм` : '';     // так видно микросмещения
      if (w) { hdr('Стена' + bent); if (byKey.has(`wall:${w.id}`)) props.push(fld(`wall:${w.id}`)); } else hdr('Грань' + bent);
    } else if (!one && (nodes.length || lines.length || faces.length)) props.push(`<div class="m">Выбрано: граней ${faces.length}, линий ${lines.length}, узлов ${nodes.length}</div>`);
    const fill = this.app.selCells();
    if (fill.cells.length) props.push(`<button class="finish" data-act="fill">${fill.cells.length > 1 ? `Затянуть в грани: ${fill.cells.length}` : 'Затянуть в грань'}</button>`);
    else if (fill.bent) props.push('<div class="m">Контур не в одной плоскости. Проведи линию по сгибу — затянется по частям.</div>');
    this.app.menu.innerHTML =
      `<div id="info">${info.join('')}</div>` +
      (tool ? `<button class="finish" data-act="finish">Закончить — ${tool.name}</button>` : '') +
      `<div id="props">${props.join('')}</div>` + this.calcHtml() +
      `<div id="bottom"><button data-act="delete" ${this.app.deletable() ? '' : 'disabled'}>Удалить</button>` +
      `<button data-act="undo" ${this.app.hist.canUndo ? '' : 'disabled'}>Отменить</button><button data-act="redo" ${this.app.hist.canRedo ? '' : 'disabled'}>Вернуть</button></div>`;
  }

  /**
   * Объекты и зоны (шаг Б): имя объекта и зоны правится прямо в строке; касание по зоне — открыть её. Файл — объект
   * целиком: «Сохранить файл» — текущий, «Открыть файл» — встаёт рядом со своими, ничего не затирает.
   */
  filesHtml(): string {
    const cur = this.app.lib.index.active, rows: string[] = [];
    for (const o of this.app.lib.index.objects) {
      rows.push(`<input class="name obj" data-rename="o:${o.id}" value="${esc(o.name)}" aria-label="Имя объекта">`);
      for (const z of o.zones) {
        const on = cur?.object === o.id && cur.zone === z.id;
        rows.push(on ? `<input class="name zone on" data-rename="z:${z.id}" value="${esc(z.name)}" aria-label="Имя зоны">`
          : `<button class="zone" data-act="zone" data-object="${o.id}" data-zone="${z.id}">${esc(z.name)}</button>`);
      }
      if (cur?.object === o.id) rows.push('<button class="zone add" data-act="newzone">+ зона</button>');
    }
    return `<div id="info"><div class="m wrap">Объекты и зоны. Имя правится прямо в строке, зона открывается касанием. Файл — объект целиком: все зоны и числа.</div></div>` +
      `<div id="files">${rows.join('')}</div>` +
      '<button class="finish" data-act="newobject">+ объект</button>' +
      '<div id="bottom"><button data-act="savefile">Сохранить файл</button><button data-act="openfile">Открыть файл</button><button data-act="files">Закрыть</button></div>' +
      '<input type="file" id="openFile" accept=".json,application/json" hidden>';
  }

  /** Поле: касание ставит в него курсор; набор виден сразу — выделенное число или подчёркнутый набор (027, 029). */
  fieldHtml(x: Field): string {
    const on = this.app.edit.key === x.key && !this.app.calc.on; let v = x.value === null ? '' : fmtNum(x.value);
    if (on && this.app.edit.sel && this.app.edit.input) v = `<span class="sel">${this.app.edit.input}</span>`;
    else if (on && this.app.edit.dirty) v = `<span class="typing">${this.app.edit.input || '&nbsp;&nbsp;'}</span>`;
    const held = !!x.step && this.app.held.has(x.key);              // число шага держит шаг (055)
    // число точки (034, 066): кружок в цвет оси — залит ярко, если число замерено; серым, как и цифры, если его даёт поле
    const dot = x.axis !== undefined ? `<i class="dot a${x.axis} ${x.state}"></i>` : '';
    const by = x.state === 'field' && !on ? '<small class="by">поле</small>' : '';
    return `<button class="vrow fld${on ? ' on' : ''}${held ? ' held' : ''}${x.state ? ` ${x.state}` : ''}" data-act="focus" data-key="${x.key}"><span class="lbl">${dot}${x.label}${held ? ' <small class="m">держит</small>' : ''}</span><span class="pv">${by}${v}</span></button>`;
  }
  /** Калькулятор: история, табло (касание — обычный калькулятор, Enter — «равно»), кнопки. */
  calcHtml(): string {
    const fx = this.app.numbers.field(this.app.edit.key);
    const disp = this.app.calc.on
      ? `<button id="disp" class="on" data-act="calc"><small>Калькулятор · Enter — равно, Esc — выйти</small>${this.app.calc.input || '0'}</button>`
      : `<button id="disp" data-act="calc"><small>${fx ? fx.label : 'поле не выбрано'}</small><span class="hint">калькулятор</span></button>`;
    const keys = ['clear:C:op', 'back:⌫:op', '÷:÷:op', '×:×:op', '7:7', '8:8', '9:9', '−:−:op', '4:4', '5:5', '6:6', '+:+:op', '1:1', '2:2', '3:3', 'enter:⏎:enter', '0:0:zero', '.:.'];
    return `<div id="calc"><div id="hist">${this.app.calc.hist.slice(0, 3).map(h => `<div>${h}</div>`).join('')}</div>${disp}<div id="keys">` +
      keys.map(k => { const [key, label, cls] = k.split(':'); return `<button class="${cls ?? ''}" data-act="key" data-key="${key}">${label}</button>`; }).join('') + '</div></div>';
  }
}
