// Кнопки и меню: верхняя строка, правое меню, панель высот, разбор нажатий.
// Методы App: подмешиваются в прототип в app.ts.
import defaults from '../config/defaults.json';
import { SLOT_COUNT, groupOf } from '../core/doc.ts';
import type { HMode } from '../core/model.ts';
import type { Axis } from '../core/types.ts';
import { AXES } from '../core/types.ts';
import type { Tool, BrushX } from './types.ts';
import { ipadView, setIpadView } from './viewport.ts';
import type { App } from './app.ts';

const AXIS_NAME: Record<Axis, string> = { b: 'синяя', g: 'зелёная', h: 'высота' };
const TOOL_HINT: Record<Tool, string> = {
  select: 'Касание — выделить, по пустому месту — рамка, значок можно тянуть',
  wall: 'Стена: касания ставят углы, двойное касание — конец',
  laser: 'Лазер: нажмите и тяните, поворот прилипает к стенам',
  point: 'Точка: касание по стене — вертикаль по панели высот; по стоящей точке — добавить запрос',
  vector: 'Вектор: коснитесь источника, затем стены или точки',
};

export const menuMethods = {
  renderTop(this: App): void {
    const c = this.colors;
    const tb = (label: string, cls: string, act: string, extra = '') =>
      `<button class="tb ${cls}" data-act="${act}" ${extra}>${label}</button>`;
    const sw = (col: string) => `<span class="sw" style="border-color:${col};background:${col}"></span>`;
    const half = `<span class="sw" style="border-color:${c.blueAxis};background:linear-gradient(90deg,${c.blueAxis} 50%,${c.greenAxis} 50%)"></span>`;
    const brush = (b: BrushX, label: string, s: string) =>
      tb(`${s}${label}`, this.tool === 'point' && this.brush === b ? 'on' : '', 'brush', `data-brush="${b}"`);
    const tri = (col: string, down: boolean) => `<span class="tri ${down ? 'down' : 'up'}" style="color:${col}"></span>`;
    const o = this.lib.index.objects.find(x => x.id === this.objectId);
    const z = o?.zones.find(x => x.id === this.zoneId);
    const views = tb('Сверху', this.view === 'plan' ? 'on' : '', 'view-plan') + tb('Вид спереди', this.view === 'front' ? 'on' : this.doc.walls.length ? '' : 'dim', 'view-front');
    // самая левая кнопка: нажата — построение архитектуры, отжата — образмеривание
    this.top.innerHTML =
      tb('Архитектура', this.arch ? 'on' : '', 'arch') + '<span class="sep"></span>' +
      tb(`${this.esc(o?.name ?? '')} · ${this.esc(z?.name ?? '')}`, '', 'modal') + '<span class="sep"></span>' +
      (this.arch
        ? tb('Стена', this.tool === 'wall' ? 'on' : '', 'tool', 'data-tool="wall"') +
          tb('Лазер', this.tool === 'laser' ? 'on' : '', 'tool', 'data-tool="laser"') +
          '<span class="sep"></span>' + views
        : brush('blue', 'Синяя', sw(c.blueAxis)) + brush('green', 'Зелёная', sw(c.greenAxis)) + brush('both', 'Обе', half) +
          brush('height', 'Высота', tri(c.heightTriangle, false)) +
          '<span class="sep"></span>' + views +
          tb('Вектор', this.tool === 'vector' ? 'on' : '', 'tool', 'data-tool="vector"')) +
      (!this.arch && this.tool === 'vector'
        ? tb('Авто', this.vecAxis === null ? 'on' : '', 'vaxis', 'data-axis=""') +
          tb(`${sw(c.blueAxis)}Синий`, this.vecAxis === 'b' ? 'on' : '', 'vaxis', 'data-axis="b"') +
          tb(`${sw(c.greenAxis)}Зелёный`, this.vecAxis === 'g' ? 'on' : '', 'vaxis', 'data-axis="g"')
        : '') +
      '<span class="sep"></span>' + tb('Выгрузить DXF', '', 'dxf');
  },

  /** Значение поля в фокусе — как в обычном поле ввода: своё число выделено целиком; правка видна сразу, подчёркнута. */
  live(this: App, focused: boolean, shown: string): string {
    if (!focused || this.calcMode) return shown;
    this.syncEdit();
    if (this.inputSel && this.input !== '') return `<span class="sel">${this.esc(this.input)}</span>`;
    if (this.input !== this.inputOrig) return `<span class="typing">${this.input === '' ? '&nbsp;&nbsp;' : this.esc(this.input)}</span>`;
    return shown;
  },

  /** Имя нажатого инструмента для кнопки «Закончить». */
  toolName(this: App): string {
    const brushes: Record<BrushX, string> = { blue: 'Синяя', green: 'Зелёная', both: 'Обе', height: 'Высота', floor: 'Высота' };
    return this.tool === 'point' ? brushes[this.brush] : this.tool === 'wall' ? 'Стена' : this.tool === 'laser' ? 'Лазер' : this.tool === 'vector' ? 'Вектор' : '';
  },

  focusLabel(this: App): string {
    const f = this.focus;
    if (!f) return '';
    if (f.kind === 'header') return `Вся вертикаль · ${AXIS_NAME[f.axis]}`;
    if (f.kind === 'vgroup') return '↗ Длина вектора · вся колонка';
    if (f.kind === 'vlen') {
      const v = this.doc.model.vectors.get(f.vector);
      const mk = v && this.doc.markerOfPoint(v.to);
      return mk && mk.pointIds.length > 1 ? `↗ Длина вектора · ${this.doc.pointLabel(mk, v!.to)}` : '↗ Длина вектора';
    }
    if (f.kind === 'slot') return `Панель высот · слот ${f.index + 1}`;
    if (f.kind === 'wallh') return 'Высота стены';
    const m = this.doc.markerOfPoint(f.cell.point);
    return `${m ? this.doc.pointLabel(m, f.cell.point) : 'Точка'} · ${AXIS_NAME[f.cell.axis]}`;
  },

  renderMenu(this: App): void {
    const d = this.doc;
    const m = this.selMarker();
    const empty = d.cells().filter(c => d.isEmpty(c)).length;
    const hinfo = d.model.heightsInfo();
    const l2 = this.view === 'front' ? `Горизонт лазера: ${this.fmt(hinfo.dRef)} над полом${hinfo.refPoint ? '' : ' (запас, замеров пола нет)'}` : !d.laser ? 'Лазера нет — поставьте его' : this.selVec ? 'Вектор' : m ? (m.pointIds.length > 1 ? `Вертикаль · ${m.pointIds.length} точки` : 'Точка') : 'Ничего не выбрано';
    const l3 = this.arch ? 'Построение архитектуры: стены и лазер' : d.cells().length === 0 ? 'Запросов пока нет' : empty ? `Пустых запросов: ${empty}` : 'Все запросы заполнены';
    const ks = this.selKeys();
    const selLine = ks.size > 1 ? `Выделено объектов: ${ks.size}` : this.selLaser ? 'Лазер' : this.wallPicked && this.selWall ? 'Отрезок стены' : null;
    const line2 = this.view === 'plan' && d.laser && selLine ? selLine : l2;
    const first = this.notice ? `<div class="notice">${this.esc(this.notice)}</div>` : `<div>${TOOL_HINT[this.tool]}</div>`;
    // при выделенном векторе подсказки убраны: его меню должно помещаться целиком (сообщение «почему не вышло» остаётся)
    // инструмент нажат — наверху меню всегда «Закончить»: это то же, что отжать его кнопку (решение 032)
    let html = this.tool !== 'select' ? `<button class="finish" data-act="finish">Закончить — ${this.toolName()}</button>` : '';
    html += this.selVec ? (this.notice ? `<div id="info">${first}</div>` : '') : `<div id="info">${first}<div class="m">${line2}</div><div class="m">${l3}</div></div>`;
    if (this.view === 'front') {
      const wf = this.focus?.kind === 'wallh';
      html += `<div class="prow hdr"><span class="lbl">Высота стены</span><div class="pcell h ${wf ? 'focus' : ''}"><button class="pv" data-act="wallh">${this.live(wf, this.fmt(d.wallHeight))}</button></div></div>`;
    }

    if (m) {
      html += '<div id="props"><div class="axh"><span></span><span>синяя</span><span>зелёная</span><span>высота</span></div>';
      if (m.lineId) {
        const line = d.model.lines.get(m.lineId)!;
        html += '<div class="prow hdr"><span class="lbl">Вся вертикаль</span>';
        for (const a of AXES) {
          const foc = this.focus?.kind === 'header' && this.focus.marker === m.id && this.focus.axis === a;
          const v = line.axis === a && line.value !== null ? this.fmt(line.value) : '—';
          html += `<div class="pcell ${a} ${foc ? 'focus' : ''}"><button class="pv ${v === '—' ? 'ghost' : ''}" data-act="focus-h" data-m="${m.id}" data-axis="${a}">${this.live(foc, v)}</button></div>`;
        }
        html += '</div>';
      }
      const solved = d.model.solve();
      const cells = d.cells();
      for (const pid of [...m.pointIds].reverse()) {
        const p = d.model.points.get(pid)!;
        html += `<div class="prow"><span class="lbl">${d.pointLabel(m, pid)}</span>`;
        for (const a of AXES) {
          const auth = d.model.authored(pid, a);
          const foc = this.focus?.kind === 'cell' && this.focus.cell.point === pid && this.focus.cell.axis === a;
          // ось, в которую пришёл вектор без длины, ведёт в меню вектора — даже без пометки-ожидания
          const wv = cells.find(c => c.point === pid && c.axis === a)?.vector
            ?? [...d.model.vectors.values()].find(v => v.to === pid && v.axis === a && v.length === null)?.id;
          const res = solved.get(pid)![a];
          const val = auth !== null ? this.fmt(auth) : wv ? '—' : this.fmt(res.value);
          // откуда число (решение 034): вектор (ждёт длину или задаёт), координата (запрос или своё число), иначе поле
          const src = res.source?.kind === 'vector' ? d.model.vectors.get(res.source.vector) : undefined;
          const via = wv ? d.model.vectors.get(wv) : src;
          const kind = via ? 'vector' : p.axes[a].request || res.source?.kind === 'own' ? 'coord' : 'field';
          // кружок: поле — залит и приглушён серым, как его цифры; ждёт ввода — пустой яркий; введено — залит ярко
          const dot = kind === 'field' ? 'field' : !wv && auth !== null ? 'fill' : 'wait';
          // подпись одним словом: «вектор» (ведёт в меню вектора), «поле»; у координаты подписи нет
          const tag = kind === 'vector' ? `<button class="tag link" data-act="selvec" data-g="${groupOf(via!)}">вектор</button>`
            : kind === 'field' ? '<span class="tag">поле</span>' : '<span class="tag"></span>';
          // пока вектор ждёт длину, ячейка ведёт в его меню: в точке длину не вводят
          const act = wv ? `data-act="selvec" data-g="${groupOf(via!)}"` : `data-act="focus" data-p="${pid}" data-axis="${a}"`;
          html += `<div class="pwrap"><div class="pcell ${a} ${foc ? 'focus' : ''}">` +
            `<button class="rq ${a} ${dot} ${p.axes[a].request ? 'on' : ''}" data-act="req" data-p="${pid}" data-axis="${a}" title="запрос"><i></i></button>` +
            `<button class="pv ${auth === null ? 'ghost' : ''}" ${act}>${this.live(foc, val)}</button></div>` + tag + '</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    if (this.selVec) html += this.vectorMenu(this.selVec);

    if (this.focus?.kind === 'cell' && this.focus.cell.axis === 'h' && !this.focus.cell.vector) {
      const fp = d.model.points.get(this.focus.cell.point);
      if (fp?.floor) html += '<div class="note">Замер пола: число от горизонта вниз до пола</div>';
      else {
        const chip = (mode: HMode, label: string) => `<button class="chip ${this.hmode === mode ? 'on' : ''}" data-act="hmode" data-mode="${mode}">${label}</button>`;
        html += `<div class="chips">${chip('horizon', 'от горизонта')}${chip('ref', 'от пола')}${chip('under', 'от пола под точкой')}</div>`;
      }
    }
    // табло: набор для полей виден в самих полях; нажал на табло — здесь обычный калькулятор
    const disp = this.calcMode
      ? `<button id="disp" class="on" data-act="calc"><small>Калькулятор · Enter — равно, Esc — выйти</small>${this.esc(this.calcInput) || '0'}</button>`
      : `<button id="disp" data-act="calc"><small>${this.focusLabel() || 'выберите ячейку'}</small><span class="hint">калькулятор</span></button>`;
    html += `<div id="calc"><div id="hist">${this.history.slice(0, 3).map(h => `<div>${h}</div>`).join('')}</div>` + disp +
      '<div id="keys">' +
      ['clear:C:op', 'back:⌫:op', '÷:÷:op', '×:×:op',
        '7:7', '8:8', '9:9', '−:−:op',
        '4:4', '5:5', '6:6', '+:+:op',
        '1:1', '2:2', '3:3', 'enter:⏎:enter',
        '0:0:zero', '.:.'].map(k => {
        const [key, label, cls] = k.split(':');
        return `<button class="${cls ?? ''}" data-act="key" data-key="${key}">${label}</button>`;
      }).join('') + '</div></div>';
    html += `<div id="bottom"><button data-act="undo" ${this.undo.length ? '' : 'disabled'} title="⌘Z">Отменить</button>` +
      `<button data-act="redo" ${this.redo.length ? '' : 'disabled'} title="⌘⇧Z">Вернуть</button>` +
      `<button data-act="deselect" ${this.hasSel() || this.input || this.vecFrom || this.wallDraft.length ? '' : 'disabled'} title="Esc">Снять</button>` +
      `<button data-act="delete" ${this.hasSel() ? '' : 'disabled'} title="Delete">Удалить</button></div>`;
    this.menu.innerHTML = html;
  },

  /** Меню вектора: цвет, галочки, длины (только здесь) и «Убрать». */
  vectorMenu(this: App, gid: string): string {
    const d = this.doc;
    const vs = d.groupVectors(gid);
    const first = vs[0];
    if (!first) return '';
    const axis = first.axis as 'b' | 'g';
    const color = (a: 'b' | 'g', label: string) => `<button class="chip ${axis === a ? 'on ' + a : ''}" data-act="vcolor" data-g="${gid}" data-axis="${a}">${label}</button>`;
    const check = (on: boolean, act: string, label: string) =>
      `<button class="check ${on ? 'on' : ''}" data-act="${act}" data-g="${gid}"><i>${on ? '✓' : ''}</i>${label}</button>`;
    const row = (label: string, value: number | null | undefined, foc: boolean, attrs: string) =>
      `<div class="vrow"><span class="lbl">${label}</span><div class="pcell ${axis} ${foc ? 'focus' : ''}"><button class="pv ${value == null ? 'ghost' : ''}" ${attrs}>${this.live(foc, value == null ? '—' : this.fmt(value))}</button></div></div>`;
    const setter = d.groupSetter(gid);
    let html = `<div id="props" class="vec"><div class="chips">${color('b', 'Синий')}${color('g', 'Зелёный')}</div>`;
    html += '<div class="checks">';
    if (setter !== null) html += check(setter, 'vsetter', 'задающий');
    html += check(vs.every(v => v.direct), 'vdirect', 'прямой (параллельно лучу)') + '</div>';
    html += `<div class="vhead">↗ Длина вектора<button class="mini" data-act="delvec" data-g="${gid}">Убрать вектор</button></div>`;
    if (vs.length > 1) {
      const common = vs.every(v => v.length !== null && v.length === first.length) ? first.length : null;
      html += row('вся колонка', common, this.focus?.kind === 'vgroup' && this.focus.group === gid, `data-act="focus-g" data-g="${gid}"`);
    }
    for (const v of [...vs].reverse()) {
      const mk = d.markerOfPoint(v.to)!;
      html += row(vs.length > 1 ? d.pointLabel(mk, v.to) : 'длина', v.length, this.focus?.kind === 'vlen' && this.focus.vector === v.id, `data-act="focus-v" data-v="${v.id}"`);
    }
    return html + '</div>';
  },

  renderHeightPanel(this: App): void {
    const el = this.hpanel;
    // панель высот видна всегда, в обоих видах (v3 §4): ничто не появляется и не пропадает само
    el.hidden = false;
    const slot = (i: number) => {
      const v = this.doc.slots[i];
      const foc = this.focus?.kind === 'slot' && this.focus.index === i;
      return `<button class="slot ${foc ? 'focus' : ''} ${v === null ? 'empty' : ''}" data-act="slot" data-i="${i}">${this.live(foc, v === null ? '—' : this.fmt(v!))}</button>`;
    };
    el.innerHTML = '<div class="hp-title">Высоты</div>' +
      Array.from({ length: SLOT_COUNT }, (_, i) => slot(i)).join('') +
      `<button class="mini" data-act="presets">Пресеты ▾</button>` +
      (this.presetsOpen ? '<div class="presets">' + defaults.heightPresets.map((pr, i) =>
        `<button data-act="preset" data-i="${i}"><b>${this.esc(pr.name)}</b><span>${pr.values.join(' · ')}</span></button>`).join('') + '</div>' : '');
  },

  bindMenu(this: App): void {
    const onTap = (e: Event) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      this.act(el.dataset.act!, el.dataset);
    };
    this.menu.addEventListener('click', onTap);
    this.top.addEventListener('click', onTap);
    this.hpanel.addEventListener('click', onTap);
    this.modalEl.addEventListener('click', e => {
      if (e.target === this.modalEl) { this.act('modal-close', {}); return; }
      onTap(e);
    });
  },

  act(this: App, a: string, ds: DOMStringMap): void {
    switch (a) {
      case 'arch': this.setArch(!this.arch); break;
      // кнопка инструмента — нажал / отжал, как «Архитектура»; отжатая — обычный выбор и перемещение (решение 032)
      case 'tool': this.setTool(this.tool === ds.tool ? 'select' : ds.tool as Tool); break;
      case 'brush':
        if (this.tool === 'point' && this.brush === ds.brush) this.setTool('select');
        else { this.brush = ds.brush as BrushX; this.setTool('point'); }
        break;
      // кнопки видов — ещё и кадрирование: повторное нажатие вписывает всё в экран
      // кнопки видов всегда вписывают всё в экран: потерять сцену нельзя
      case 'view-plan': this.view = 'plan'; this.fitPlan(); break;
      case 'view-front':
        if (!this.doc.walls.length) { this.say('Вид спереди: сначала нарисуйте стены'); break; }
        this.selVec = null;
        if (!this.frontSeg()) this.selWall = this.defaultFrontWall();
        this.enterFront();
        break;
      case 'deselect': this.escape(); break;
      case 'calc': this.commitPending(); this.calcMode = !this.calcMode; this.refresh(); break;
      case 'selvec': this.selectVector(ds.g!); this.refresh(); break;
      case 'vcolor': this.mutate(() => this.doc.setGroupAxis(ds.g!, ds.axis as 'b' | 'g')); break;
      case 'vsetter': this.mutate(() => this.doc.setGroupSetter(ds.g!, !this.doc.groupSetter(ds.g!))); break;
      case 'vdirect': { const on = this.doc.groupVectors(ds.g!).every(v => v.direct); this.mutate(() => this.doc.setGroupDirect(ds.g!, !on)); break; }
      case 'focus-v': this.commitPending(); this.calcMode = false; this.focus = { kind: 'vlen', vector: ds.v! }; this.resetEdit(); this.refresh(); break;
      case 'presets': this.presetsOpen = !this.presetsOpen; this.renderHeightPanel(); break;
      case 'preset': {
        const pr = defaults.heightPresets[Number(ds.i)];
        if (pr) this.mutate(() => { for (let i = 0; i < SLOT_COUNT; i++) this.doc.setSlot(i, pr.values[i] ?? null); });
        this.presetsOpen = false;
        break;
      }
      case 'slot': this.commitPending(); this.calcMode = false; this.focus = { kind: 'slot', index: Number(ds.i) }; this.resetEdit(); this.refresh(); break;
      case 'wallh': this.commitPending(); this.calcMode = false; this.focus = { kind: 'wallh' }; this.resetEdit(); this.refresh(); break;
      case 'hmode': this.hmode = ds.mode as HMode; this.refresh(); break;
      case 'modal': void this.openModal(); break;
      case 'ipad-view': setIpadView(!ipadView()); void this.openModal(); break;
      case 'modal-close': this.modal = false; this.modalEl.hidden = true; this.refresh(); break;
      case 'obj-open': void this.openZone(ds.o!, this.lib.object(ds.o!).zones[0]!.id); break;
      case 'zone-open': void this.openZone(this.objectId, ds.z!); break;
      case 'obj-new': { const n = prompt('Название объекта', ''); if (n?.trim()) void this.newObject(n.trim()); break; }
      case 'obj-rename': { const o = this.lib.object(ds.o!); const n = prompt('Название объекта', o.name); if (n?.trim()) void this.lib.renameObject(o.id, n.trim()).then(() => this.openModal()).then(() => this.renderTop()); break; }
      case 'zone-new': { const n = prompt('Название зоны', ''); if (n?.trim()) void this.newZone(n.trim()); break; }
      case 'zone-rename': { const z = this.lib.object(this.objectId).zones.find(x => x.id === ds.z)!; const n = prompt('Название зоны', z.name); if (n?.trim()) void this.lib.renameZone(this.objectId, z.id, n.trim()).then(() => this.openModal()).then(() => this.renderTop()); break; }
      case 'backup': void this.downloadBackup(); break;
      case 'restore-file': this.pickBackup(); break;
      case 'snap-restore': void this.restoreSnapshot(Number(ds.seq)); break;
      case 'finish': this.setTool('select'); break;
      case 'undo': this.doUndo(); break;
      case 'redo': this.doRedo(); break;
      case 'delete': this.deleteSelection(); break;
      case 'key': this.press(ds.key!); break;
      case 'focus': this.commitPending(); this.calcMode = false; this.focus = { kind: 'cell', cell: { point: ds.p!, axis: ds.axis as Axis } }; this.resetEdit(); this.refresh(); break;
      case 'focus-g': this.commitPending(); this.calcMode = false; this.focus = { kind: 'vgroup', group: ds.g! }; this.resetEdit(); this.refresh(); break;
      case 'vaxis': this.vecAxis = ds.axis === '' ? null : (ds.axis as Axis as 'b' | 'g'); this.refresh(); break;
      case 'dxf': this.downloadDxf(); break;
      case 'delvec': this.mutate(() => this.doc.removeGroup(ds.g!)); break;
      case 'focus-h': this.commitPending(); this.calcMode = false; this.focus = { kind: 'header', marker: ds.m!, axis: ds.axis as Axis }; this.resetEdit(); this.refresh(); break;
      case 'req': {
        const p = ds.p!, ax = ds.axis as Axis;
        const cur = this.doc.model.points.get(p)!.axes[ax].request;
        this.mutate(() => this.doc.model.setRequest(p, ax, !cur));
        break;
      }
    }
  },
};

export type Menu = typeof menuMethods;
