// Верхние кнопки и правое меню: подсказка, где курсор, вид; поля; что выбрано; «Затянуть»; калькулятор; низ меню.
import { horizonAboveFoot } from '../engine/laser.ts';
import { SAME_MM, flatness } from '../engine/scene.ts';
import { offsetFrom } from '../engine/surface.ts';
import { toView } from '../engine/view.ts';
import type { App } from './app.ts';
import { fmtNum } from './field.ts';
import type { Field } from './numbers.ts';
import { LASER_KEY } from './snap.ts';
import { toolsOf } from './tools/index.ts';
import { isPointTool } from './tools/point.ts';
import { colReq, selVCol } from './column.ts';
import { selVector, vecOf, vectorAxes, vectorInto, vectorState } from './tools/vector.ts';

const mm = (v: number) => String(Math.round(v));
const AXIS_LABEL = [[0, 'синий'], [1, 'зелёный'], [2, 'высота']] as const;
/** Стрелка вектора на кнопке (088): цвет — ось, которую вектор задаёт. */
const ARROW = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 12h14M12.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Panel {
  constructor(private app: App) {}

  renderTop(): void {
    const tb = (label: string, on: boolean, act: string, extra = '') => `<button class="tb${on ? ' on' : ''}" data-act="${act}" ${extra}>${label}</button>`;
    // самая левая — «Архитектура» (решение 020): нажата — её инструменты; отжата — образмерка (её инструменты — дальше)
    const w = this.app.where();                                     // объект и зона (шаг Б): касание — их список, файл
    this.app.top.innerHTML = tb(`${esc(w.object.name)} · ${esc(w.zone.name)}`, this.app.files, 'files', 'title="Объекты и зоны, сохранить и открыть файл"') + '<span class="sep"></span>' +
      tb('Архитектура', this.app.arch, 'arch', 'title="Нажата — стены, линии и лазер; отжата — образмерка"') +
      toolsOf(this.app.arch).map(t => (t.dot !== undefined ? `<button class="tb dotb a${t.dot}${this.app.tool === t.id ? ' on' : ''}" data-act="tool" data-tool="${t.id}" title="${t.name}" aria-label="${t.name}"></button>`
        : t.id === 'vector' ? AXIS_LABEL.map(([a, n]) => `<button class="tb arrb a${a}${this.app.tool === t.id && this.app.vecAxis === a ? ' on' : ''}" data-act="tool" data-tool="vector" data-axis="${a}" title="Вектор: ${n}" aria-label="Вектор: ${n}">${ARROW}</button>`).join('')
        : tb(t.name, this.app.tool === t.id, 'tool', `data-tool="${t.id}"`))).join('') + '<span class="sep"></span>' +
      tb('Орто', !!this.app.views.shown(), 'ortho', 'title="Выбрано — прямо на выбранное, с той стороны, откуда выбрал; иначе — ближайший прямой вид"') + tb('3D', !this.app.views.shown(), 'view3d') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', false, 'dxf');
  }

  renderMenu(): void {
    if (this.app.files) { this.app.menu.innerHTML = this.filesHtml(); return; }
    const info: string[] = [], tool = this.app.current();
    if (this.app.notice) info.push(`<div class="notice">${this.app.notice}</div>`);
    else if (tool && this.app.held.has('len')) info.push(`<div>Длина ${fmtNum(this.app.held.get('len')!)} держит отрезок — покажи, куда: касание или Enter</div>`);
    else if (tool) info.push(`<div>${tool.hint(this.app)}</div>`);
    else if (!this.app.arch) info.push(`<div class="m">Образмерка: цветные кнопки — точка по оси (касание по точке, у линии, по стене); касание по точке — её числа от лучей лазера, тянешь поставленную — едет по своей линии или стене, кружок у числа — запрос «эту ось мерю», Enter — пересчёт, стёр число — замер снят, «Удалить» — замеры точки, а пустую точку — целиком; по стрелке — вектор; по стене — выбрать её для «Орто»; по пустому — вид${!this.app.views.shown() ? ', повести — повернуть' : ''}. «Вектор» — прострел от точки. Чертёж и лазер правятся в «Архитектуре»</div>`);
    else info.push(`<div class="m">${!this.app.views.shown() ? 'Повести — повернуть; касание — выделить' : 'Касание — выделить; повести — рамка'}${this.app.parts().nodes.size ? ', ручки выбранного тянутся' : ''}</div>`);
    if (this.app.snap) { const q = this.app.snap.q; info.push(`<div class="m">вдоль ${mm(q[0])} · вглубь ${mm(-q[1])} · высота ${mm(q[2])}</div>`); }
    info.push(`<div class="m">${this.app.views.lookName()}</div>`);
    const cy = this.app.cycleInfo();                               // наложенное под курсором: касание ещё раз — следующее
    if (cy) info.push(`<div class="m">Здесь ${cy.n} одно под другим: взято ${cy.i + 1}-е, коснись ещё раз — следующее</div>`);
    const fields = this.app.numbers.fields(); const byKey = new Map(fields.map(x => [x.key, x]));
    const fld = (key: string) => this.fieldHtml(byKey.get(key)!);
    // меню — карточками (100): инструмент — своя карточка (его числа, его настройки, «Закончить»), каждое выбранное — своя
    const toolItems: string[] = [], props: string[] = [], CARD = '\u0001';
    if (byKey.has('len')) toolItems.push(fld('len'));
    if (byKey.has('wallh')) toolItems.push(fld('wallh'));
    const hdr = (t: string) => props.push(`${CARD}<div class="hdr"><span class="lbl">${t}</span></div>`);
    if (byKey.has('fov')) { hdr('Вид'); props.push(fld('fov')); }
    const faces = this.app.selIds('f'), nodes = this.app.selIds('n'), lines = this.app.selIds('l');
    const one = nodes.length + lines.length + faces.length === 1;
    if (this.app.sel.has(LASER_KEY)) {                              // лазер (research/016-laser): как стоит — только сведения; как двигать
      const L = this.app.laserInfo(); hdr('Лазер');
      props.push(`<div class="m">стоит на ${mm(L.h - horizonAboveFoot())} · горизонт на ${mm(L.h)} (от пола чертежа) · повёрнут на ${fmtNum(Math.round(L.deg * 10) / 10)}°</div>`);
      props.push('<div class="m">Корпус тянуть — переедет (липнет дном); на виде сверху синий или зелёный луч тянуть — повернётся; спереди или сбоку — выше или ниже. «Закончить» — вид встанет ровно по лучам</div>');
      props.push('<button class="finish" data-act="laserdone">Закончить — лазер</button>');
    }
    if (one && nodes.length) hdr(this.app.arch ? 'Узел' : this.app.sc.stalks.has(nodes[0]!) ? 'Точка на ножке' : 'Точка');
    if (one && nodes.length && this.app.stalkOffer?.id === nodes[0]) props.push('<button class="finish" data-act="stalk" title="Едет за соседкой, стену не держит">На ножку</button>');
    for (const [axis, label] of AXIS_LABEL) {                       // числа точки (066); ось, которую даёт вектор, — «по вектору»
      if (byKey.has(`m${axis}`)) { props.push(fld(`m${axis}`)); continue; }
      const v = !this.app.arch && one && nodes.length ? vectorInto(this.app.sc, nodes[0]!, axis) : undefined; if (!v) continue;
      props.push(`<div class="trow"><span class="tog"><span class="lbl">${label}</span></span><button class="fld" data-act="selvec" data-id="${v.id}" title="Ось даёт вектор — касание выбирает его"><span class="pv"><small class="by">по вектору</small>${fmtNum(Math.abs(this.app.sc.p(nodes[0]!)[axis]!))}</span></button></div>`);
    }
    const gid = selVCol(this.app);                                 // вектор во всю вертикаль (100): ось, шапка, длины сверху вниз
    if (gid) {
      const sc = this.app.sc, g = sc.vcols.get(gid)!, ax = vecOf(sc, g.pairs[0]!)?.axis ?? 0; hdr(`Вектор во всю вертикаль · длин ${g.pairs.length}`);
      props.push(`<div class="seg">${AXIS_LABEL.map(([a, t]) => `<button class="ax${a === ax ? ' on' : ''}" data-act="gaxis" data-axis="${a}" title="Ось: что задаёт длина">${t}</button>`).join('')}</div>`);
      // одно число всем (шапка, 100): строка над длинами, отделена; длины от него — серые, без подписи (как в вертикали)
      if (byKey.has('gh')) props.push(`<div class="trow allrow"><span class="tog"><span class="lbl">всем</span></span>${this.valHtml(byKey.get('gh')!)}</div>`);
      for (const f of fields) if (f.key.startsWith('gl:')) {
        const vid = f.key.slice(3), dot = f.state === 'meas' || f.state === 'head' ? 'meas' : f.state === 'wait' ? 'wait' : 'field';
        props.push(this.togRow(`data-act="greq" data-id="${vid}" title="Ждёт ли эту длину (касание — поставить или снять)"`, `<i class="dot a${ax} ${dot}"></i>`, f.label, this.valHtml(f, true)));
      }
      props.push('<button class="finish" data-act="gdel">Убрать вектор</button>');
    }
    const cid = this.app.selCol();                                 // вертикаль (099): ось, шапка, столбик сверху вниз
    if (cid) {
      // как у одной точки, только столбцами: кружки осей (ждёт вся вертикаль), шапка, точки сверху вниз
      const c = this.app.sc.cols.get(cid)!; hdr(`Вертикаль · точек ${c.pts.length}`);
      const cell = (k: string) => (byKey.has(k) ? this.cellHtml(byKey.get(k)!) : '<span class="cell vec">вектор</span>');
      const g = [...AXIS_LABEL.map(([a, t]) => `<button class="rq tog ch" data-act="req" data-axis="${a}" title="Ждёт ли эту ось вся вертикаль (касание — поставить или снять)">${this.dotHtml(a, colReq(this.app, cid, a))}<span class="lbl">${t}</span></button>`),
        cell('ch0'), cell('ch1'), '<span class="cell none"></span>',
        ...[...c.pts].reverse().flatMap(id => [0, 1, 2].map(a => cell(`cc:${id}:${a}`)))];
      props.push(`<div class="cgrid">${g.join('')}</div>`);
    }
    if (isPointTool(this.app.tool) && !this.app.chain) {           // у кнопок точек: «Вертикаль» и три высоты (099)
      const v = this.app.vert;
      toolItems.push(`<div class="seg vert"><button class="ax${v.on ? ' on' : ''}" data-act="vert" title="Нажата — касание по стене ставит точки от пола до верха: низ, верх, пересечения и высоты">Вертикаль</button></div>`);
      v.hs.forEach((h, i) => toolItems.push(this.togRow(`data-act="vhon" data-i="${i}" title="Нажата — высота работает"`, `<i class="dot vt${h.on ? ' on' : ''}"></i>`, 'высота', this.valHtml(byKey.get(`vh${i}`)!), !v.on)));
    }
    const vec = selVector(this.app);
    if (vec) props.push(...this.vectorHtml(vec.id, byKey.has('vlen') ? fld('vlen') : ''));
    if (!this.app.arch && nodes.length > 1) {                        // запросы нескольких точек — одним жестом (014)
      hdr(`Точки: ${nodes.length}`);
      for (const [axis, label] of AXIS_LABEL) {
        const k = nodes.filter(id => this.app.sc.requested(id, axis)).length, m = nodes.filter(id => this.app.measured(id, axis) !== null).length;
        props.push(this.togRow(`data-act="req" data-axis="${axis}"`, this.dotHtml(axis, k ? 'wait' : 'field'), label, `<span class="pv m">запрос: ${k === nodes.length ? 'у всех' : k ? `у ${k} из ${nodes.length}` : 'нет'}${m ? ` · замерено ${m}` : ''}</span>`));
      }
    }
    if (one && lines.length) hdr('Линия');
    else if (one && faces.length) {
      const f = this.app.sc.faces.get(faces[0]!)!, w = this.app.wallOfFace(f.id), fr = this.app.frame(), dev = flatness(f.loop.map(id => toView(fr, this.app.sc.p(id))));
      const pt = Math.max(0, ...f.inner.map(id => Math.abs(offsetFrom(this.app.sc, f, this.app.sc.p(id)))));   // гнут её точки (074)
      const bent = dev > SAME_MM ? ` — не плоская: угол отходит на ${fmtNum(dev)} мм` : pt > SAME_MM ? ` — гнутая: точка на ней отходит на ${fmtNum(pt)} мм` : '';     // так видно микросмещения
      if (w) { hdr('Стена' + bent); if (byKey.has(`wall:${w.id}`)) props.push(fld(`wall:${w.id}`)); } else hdr('Грань' + bent);
    } else if (!one && (nodes.length || lines.length || faces.length) && (this.app.arch || nodes.length < 2)) props.push(`<div class="m">Выбрано: граней ${faces.length}, линий ${lines.length}, узлов ${nodes.length}</div>`);
    const fill = this.app.selCells();
    if (fill.cells.length) props.push(`<button class="finish" data-act="fill">${fill.cells.length > 1 ? `Затянуть в грани: ${fill.cells.length}` : 'Затянуть в грань'}</button>`);
    else if (fill.bent) props.push('<div class="m">Контур не в одной плоскости. Проведи линию по сгибу — затянется по частям.</div>');
    let cards = '', open = false;
    for (const it of props) { if (it.startsWith(CARD)) { cards += `${open ? '</div>' : ''}<div class="card sel">${it.slice(1)}`; open = true; } else cards += it; }
    if (open) cards += '</div>';
    const toolCard = tool ? `<div class="card tool"><div class="ttl">${tool.name}</div>${toolItems.join('')}<button class="finish" data-act="finish">Закончить</button></div>` : toolItems.join('');
    this.app.menu.innerHTML =
      `<div id="info">${info.join('')}</div>` + toolCard + this.waitHtml() +
      `<div id="props">${cards}</div>` + this.calcHtml() +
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

  /**
   * Меню вектора (docs/ui/tools/vector.md): ось — две кнопки, синяя и зелёная; «задаёт» — нет там, где замкнулось бы
   * кольцо; длина; у проверки — что вышло и расхождение; «Убрать вектор» — уходит только вектор (002).
   */
  vectorHtml(id: string, len: string): string[] {
    const sc = this.app.sc, m = sc.meas.find(x => x.id === id); if (!m || m.kind !== 'vector') return [];
    const st = vectorState(sc, id), out: string[] = [];
    out.push(`<div class="hdr"><span class="lbl">Вектор${m.length === null ? ' — ждёт длину' : st.setter ? '' : ' — проверка'}</span></div>`);
    // ось цели — три кнопки (089): яркая — эту ось вектор может задать; тусклая — её держит другой вектор или число
    // (выбрал — проверка); своя — сплошная рамка, если задаёт, жирный пунктир, если проверяет; своя ещё раз — отпустить
    const can = vectorAxes(sc, id), sets = st.setter || (m.length === null && m.setter !== false && can[m.axis]!);
    out.push(`<div class="vrow"><span class="lbl">ось цели</span><span class="seg">${AXIS_LABEL.map(([a, t]) =>
      `<button class="ax${m.axis === a ? (sets ? ' on' : ' on chk') : ''}${m.axis !== a && !can[a] ? ' dim' : ''}" data-act="vaxis" data-axis="${a}" title="${m.axis === a ? (sets ? 'Задаёт; касание — отпустить, только проверять' : 'Проверяет') : can[a] ? 'Задавать эту ось' : 'Ось держит другой — проверять её'}"><i class="dot meas a${a}"></i>${t}</button>`).join('')}</span></div>`);
    if (len) out.push(len);
    if (m.length !== null && !st.setter) out.push(`<div class="m">вышло ${fmtNum(st.actual)} · расхождение ${st.diff! > 0 ? '+' : ''}${fmtNum(st.diff!)}</div>`);
    out.push('<button class="finish" data-act="vdel">Убрать вектор</button>');
    return out;
  }

  /** Поле: касание ставит в него курсор; набор виден сразу — выделенное число или подчёркнутый набор (027, 029). */
  fieldHtml(x: Field, bare = false): string {
    const on = this.app.edit.key === x.key && !this.app.calc.on; let v = x.value === null ? '' : fmtNum(x.value);
    if (on) v = this.editHtml(v);
    const held = !!x.step && this.app.held.has(x.key);              // число шага держит шаг (055)
    const untouched = !on || (this.app.edit.sel && !this.app.edit.typed);   // откуда число — видно, пока не начал его править
    const by = untouched && !bare && (x.state === 'field' || x.state === 'head') ? `<small class="by">${x.state === 'head' ? 'вертикаль' : 'поле'}</small>` : '';
    const cls = `fld${on ? ' on' : ''}${held ? ' held' : ''}${x.state ? ` ${x.state}` : ''}`;
    if (x.axis !== undefined && x.state) return this.togRow(`data-act="req" data-axis="${x.axis}" title="Запрос: эту ось мерю (касание — поставить или снять)"`, this.dotHtml(x.axis, x.state), x.label,
      `<button class="${cls}" data-act="focus" data-key="${x.key}"><span class="pv">${by}${v}</span></button>`);
    return `<button class="vrow ${cls}" data-act="focus" data-key="${x.key}"><span class="lbl">${x.label}${held ? ' <small class="m">держит</small>' : ''}</span><span class="pv">${by}${v}</span></button>`;
  }
  /**
   * Число в поле с курсором: выделено целиком — набор заменит; набрано (или курсор снят стрелкой, касанием) — набор с
   * мигающим курсором на своём месте. Набранное, даже совпав с прежним числом, остаётся набранным, не сереет.
   */
  editHtml(v: string): string {
    const e = this.app.edit;
    if (e.sel && e.input) return `<span class="sel">${e.input}</span>`;
    if (!e.typed && !e.dirty) return e.sel ? v : `<i class="caret"></i>${v}`;   // пустое и не тронуто: серое число поля, курсор перед ним
    return `<span class="typing">${e.input.slice(0, e.pos)}<i class="caret"></i>${e.input.slice(e.pos)}</span>`;
  }
  /** Только число поля, без подписи (справа в строке с кружком); bare — и без пометки «поле», «вертикаль» (серое и так видно). */
  valHtml(x: Field, bare = false): string { const h = this.fieldHtml({ ...x, axis: undefined }, bare); return h.replace(/<span class="lbl">[\s\S]*?<\/span>(?=<span class="pv">)/, '').replace('class="vrow ', 'class="'); }
  /**
   * Строка с кружком (102): кружок и подпись — одна кнопка (касание по слову «зелёный» — то же, что по кружку: попадать
   * легче), справа — число или сведения.
   */
  togRow(attrs: string, dot: string, label: string, right: string, off = false): string {
    return `<div class="trow${off ? ' off' : ''}"><button class="rq tog" ${attrs}>${dot}<span class="lbl">${label}</span></button>${right}</div>`;
  }
  /**
   * Кружок числа точки (034) — он же галочка запроса (014): касание (по нему и по подписи, 102) ставит или снимает «эту ось мерю». Язык — как у
   * значка на чертеже (089): залит ярко — ждёт замера; тонкое яркое кольцо — замерено; серое кольцо — число даёт поле.
   */
  dotHtml(axis: 0 | 1 | 2, state: 'meas' | 'wait' | 'field' | 'head'): string { return `<i class="dot a${axis} ${state === 'head' ? 'meas' : state}"></i>`; }

  /** Ячейка вертикали (099): число; своё — чёрное, от шапки и от поля — серое, ждёт — серое в рамке; набор — как в поле. */
  cellHtml(x: Field): string {
    const on = this.app.edit.key === x.key && !this.app.calc.on; let v = x.value === null ? '' : fmtNum(x.value);
    if (on) v = this.editHtml(v);
    else if (!on && x.value === null && x.key.startsWith('ch')) v = '<small class="by">всем</small>';   // пустое число всем — подписано
    return `<button class="fld cell${on ? ' on' : ''}${x.state ? ` ${x.state}` : ''}${x.key.startsWith('ch') ? ' head0' : ''}" data-act="focus" data-key="${x.key}"><span class="pv">${v}</span></button>`;
  }
  /** Ждут замера (014): сколько осей с запросом без своего числа; касание — к следующей такой точке. В образмерке. */
  waitHtml(): string {
    if (this.app.arch || this.app.files || this.app.sel.size || this.app.tool) return '';   // только когда ничего не взято (100)
    const w = this.app.waiting(); if (!w.length) return '';
    const pts = new Set(w.map(x => x.id)).size;
    return `<button class="finish" data-act="nextreq">Ждут замера: ${w.length} ${w.length % 10 === 1 && w.length % 100 !== 11 ? 'ось' : [2, 3, 4].includes(w.length % 10) && ![12, 13, 14].includes(w.length % 100) ? 'оси' : 'осей'}${pts > 1 ? ` у ${pts} точек` : ''} — к следующей</button>`;
  }
  /** Калькулятор: история, табло (касание — обычный калькулятор, Enter — «равно»), кнопки. */
  calcHtml(): string {
    const fx = this.app.numbers.field(this.app.edit.key);
    const disp = this.app.calc.on
      ? `<button id="disp" class="on" data-act="calc"><small>Калькулятор · Enter — равно, Esc — выйти</small>${this.app.calc.input || '0'}</button>`
      : `<button id="disp" data-act="calc"><small>${fx ? fx.label : 'поле не выбрано'}</small><span class="hint">калькулятор</span></button>`;
    const keys = ['clear:C:op', 'back:⌫:op', '÷:÷:op', '×:×:op', '7:7', '8:8', '9:9', '−:−:op', '4:4', '5:5', '6:6', '+:+:op', '1:1', '2:2', '3:3', 'enter:⏎:enter', '0:0:zero', '.:.'];
    return `<div id="calc"><div id="hist">${this.app.calc.hist.slice(0, 3).map(h => `<div>${h}</div>`).join('')}</div>${disp}<div id="keys">` +
      keys.map(k => { const [key, label, cls] = k.split(':'); const hit = this.app.numbers.flash?.key === key ? ' hit' : ''; return `<button class="${cls ?? ''}${hit}" data-act="key" data-key="${key}">${label}</button>`; }).join('') + '</div></div>';
  }
}
