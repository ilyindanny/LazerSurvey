// Объекты и зоны, бэкап, выгрузка DXF.
// Методы App: подмешиваются в прототип в app.ts.
import { Doc } from '../core/doc.ts';
import { exportDxf } from '../core/dxf.ts';
import { docOpts } from './types.ts';
import { ipadView, phone } from './viewport.ts';
import type { App } from './app.ts';

export const zonesMethods = {
  async openModal(this: App): Promise<void> {
    this.snaps = await this.lib.zoneStore(this.zoneId).history();
    this.modal = true;
    this.modalEl.hidden = false;
    const L = this.lib, cur = L.object(this.objectId);
    const row = (label: string, on: boolean, act: string, attrs: string, extra = '') =>
      `<div class="mrow"><button class="mbtn ${on ? 'on' : ''}" data-act="${act}" ${attrs}>${this.esc(label)}</button>${extra}</div>`;
    const when = (t: number | null) => (t === null ? 'повреждён' : new Date(t).toLocaleString('ru-RU'));
    this.modalEl.innerHTML = `<div class="sheet"><h3>Объекты</h3>` +
      L.index.objects.map(o => row(`${o.name} · зон: ${o.zones.length}`, o.id === this.objectId, 'obj-open', `data-o="${o.id}"`,
        `<button class="mini" data-act="obj-rename" data-o="${o.id}">Переименовать</button>`)).join('') +
      `<div class="mrow"><button class="mbtn" data-act="obj-new">Новый объект</button><button class="mbtn" data-act="restore-file">Загрузить из файла</button></div>` +
      `<h3>Зоны: ${this.esc(cur.name)}</h3>` +
      cur.zones.map(z => row(z.name, z.id === this.zoneId, 'zone-open', `data-z="${z.id}"`,
        `<button class="mini" data-act="zone-rename" data-z="${z.id}">Переименовать</button>`)).join('') +
      `<div class="mrow"><button class="mbtn" data-act="zone-new">Новая зона</button><button class="mbtn" data-act="backup">Выгрузить объект в файл</button></div>` +
      `<h3>Снимки этой зоны</h3>` +
      (this.snaps.length ? this.snaps.map((s, i) => `<div class="mrow"><span class="snap ${s.valid ? '' : 'bad'}">${i === 0 ? 'сейчас · ' : ''}${when(s.savedAt)}</span>` +
        (s.valid && i > 0 ? `<button class="mini" data-act="snap-restore" data-seq="${s.seq}">Вернуть</button>` : '') + '</div>').join('') : '<div class="snap">Пока нет</div>') +
      (phone() ? `<h3>Настройки</h3><div class="mrow"><button class="mbtn ${ipadView() ? 'on' : ''}" data-act="ipad-view">Вид iPad на телефоне: ${ipadView() ? 'включён' : 'выключен'}</button></div>` : '') +
      `<div class="mrow"><button class="mbtn" data-act="modal-close">Закрыть</button></div></div>`;
  },

  async flush(this: App): Promise<void> { await this.pending; },

  async openZone(this: App, objectId: string, zoneId: string): Promise<void> {
    await this.flush();
    await this.lib.setActive(objectId, zoneId);
    let doc: Doc | null = null;
    try { const j = await this.lib.loadZone(zoneId); doc = j ? Doc.fromJSON(j, docOpts) : null; } catch { doc = null; }
    this.objectId = objectId; this.zoneId = zoneId;
    this.doc = doc ?? new Doc(docOpts);
    this.undo = []; this.redo = []; this.selected = null; this.selVec = null; this.focus = null; this.resetEdit(); this.history = []; this.wallDraft = []; this.vecFrom = null;
    this.refresh();
    await this.openModal();
  },

  async newObject(this: App, name: string): Promise<void> {
    await this.flush();
    const o = await this.lib.createObject(name);
    await this.openZone(o.id, o.zones[0]!.id);
  },

  async newZone(this: App, name: string): Promise<void> {
    await this.flush();
    const z = await this.lib.createZone(this.objectId, name);
    await this.openZone(this.objectId, z.id);
  },

  async restoreSnapshot(this: App, seq: number): Promise<void> {
    const snap = await this.lib.zoneStore(this.zoneId).snapshot(seq);
    if (!snap) return;
    this.pushUndo();
    this.doc = Doc.fromJSON(snap.data, docOpts);
    this.selected = null; this.selVec = null; this.focus = null;
    this.afterChange();
    await this.flush();
    await this.openModal();
  },

  download(this: App, name: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  async downloadBackup(this: App): Promise<void> {
    await this.flush();
    const text = await this.lib.exportObject(this.objectId);
    const o = this.lib.object(this.objectId);
    this.download(`${o.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${new Date().toISOString().slice(0, 10)}.laser-survey.json`, text, 'application/json');
    this.history.unshift(`Бэкап выгружен: ${o.name}`);
    this.renderMenu();
  },

  pickBackup(this: App): void {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        await this.flush();
        const o = await this.lib.importObject(await f.text());
        await this.openZone(o.id, o.zones[0]!.id);
        this.history.unshift(`Бэкап загружен: ${o.name}`);
        this.renderMenu();
      } catch (e) {
        alert((e as Error).message);
      }
    };
    inp.click();
  },

  downloadDxf(this: App): void {
    const out = exportDxf(this.doc);
    const name = `laser-survey-${new Date().toISOString().slice(0, 10)}.dxf`;
    const url = URL.createObjectURL(new Blob([out.text], { type: 'application/dxf' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.history.unshift(`DXF: точек ${out.pointsOut.length}, пропущено ${out.skipped.length}`);
    this.renderMenu();
  },
};

export type Zones = typeof zonesMethods;
