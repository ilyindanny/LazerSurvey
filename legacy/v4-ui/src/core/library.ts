// Объекты (заказы) и зоны. Объект — список зон; у каждой зоны свой документ в своём хранилище снимков.
import { SnapshotStore } from './store.ts';
import type { Kv } from './store.ts';

export interface ZoneMeta { id: string; name: string }
export interface ObjectMeta { id: string; name: string; created: number; zones: ZoneMeta[] }
interface Index { objects: ObjectMeta[]; active: { object: string; zone: string } | null; counter: number }

export const BACKUP_FORMAT = 'laser-survey-object';

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: 1;
  exportedAt: number;
  object: { name: string; created: number; zones: { name: string; doc: string | null }[] };
}

export class Library {
  index: Index = { objects: [], active: null, counter: 0 };
  private indexStore: SnapshotStore;
  private zoneStores = new Map<string, SnapshotStore>();

  private kv: Kv;
  private now: () => number;

  constructor(kv: Kv, now: () => number = Date.now) {
    this.kv = kv;
    this.now = now;
    this.indexStore = new SnapshotStore(kv, 'index', 8, now);
  }

  async init(): Promise<void> {
    const s = await this.indexStore.load();
    if (s) this.index = JSON.parse(s.data) as Index;
  }

  private persistIndex(): Promise<number> {
    return this.indexStore.save(JSON.stringify(this.index));
  }

  private newId(prefix: string): string {
    this.index.counter++;
    return `${prefix}${this.index.counter}`;
  }

  zoneStore(zoneId: string): SnapshotStore {
    let s = this.zoneStores.get(zoneId);
    if (!s) { s = new SnapshotStore(this.kv, `zone:${zoneId}`, 8, this.now); this.zoneStores.set(zoneId, s); }
    return s;
  }

  object(id: string): ObjectMeta {
    const o = this.index.objects.find(x => x.id === id);
    if (!o) throw new Error(`нет объекта ${id}`);
    return o;
  }

  async createObject(name: string, firstZone = 'Зона 1'): Promise<ObjectMeta> {
    const o: ObjectMeta = { id: this.newId('O'), name, created: this.now(), zones: [{ id: this.newId('Z'), name: firstZone }] };
    this.index.objects.push(o);
    this.index.active = { object: o.id, zone: o.zones[0]!.id };
    await this.persistIndex();
    return o;
  }

  async renameObject(id: string, name: string): Promise<void> {
    this.object(id).name = name;
    await this.persistIndex();
  }

  async createZone(objectId: string, name: string): Promise<ZoneMeta> {
    const z: ZoneMeta = { id: this.newId('Z'), name };
    this.object(objectId).zones.push(z);
    this.index.active = { object: objectId, zone: z.id };
    await this.persistIndex();
    return z;
  }

  async renameZone(objectId: string, zoneId: string, name: string): Promise<void> {
    const z = this.object(objectId).zones.find(x => x.id === zoneId);
    if (!z) throw new Error(`нет зоны ${zoneId}`);
    z.name = name;
    await this.persistIndex();
  }

  async setActive(objectId: string, zoneId: string): Promise<void> {
    this.object(objectId);
    this.index.active = { object: objectId, zone: zoneId };
    await this.persistIndex();
  }

  /** Записать документ зоны новым снимком. */
  saveZone(zoneId: string, doc: string): Promise<number> {
    return this.zoneStore(zoneId).save(doc);
  }

  async loadZone(zoneId: string): Promise<string | null> {
    return (await this.zoneStore(zoneId).load())?.data ?? null;
  }

  // ---------- бэкап одним файлом ----------

  async exportObject(objectId: string): Promise<string> {
    const o = this.object(objectId);
    const zones = [];
    for (const z of o.zones) zones.push({ name: z.name, doc: await this.loadZone(z.id) });
    const b: Backup = { format: BACKUP_FORMAT, version: 1, exportedAt: this.now(), object: { name: o.name, created: o.created, zones } };
    return JSON.stringify(b);
  }

  /** Загрузка бэкапа создаёт новый объект с новыми номерами: ничего из того, что уже есть, не затирается. */
  async importObject(text: string): Promise<ObjectMeta> {
    let b: Backup;
    try { b = JSON.parse(text) as Backup; } catch { throw new Error('файл не похож на бэкап'); }
    if (b.format !== BACKUP_FORMAT || b.version !== 1 || !b.object || !Array.isArray(b.object.zones)) throw new Error('файл не похож на бэкап Laser Survey');
    const exists = this.index.objects.some(o => o.name === b.object.name);
    const o: ObjectMeta = { id: this.newId('O'), name: exists ? `${b.object.name} (загружен)` : b.object.name, created: b.object.created, zones: [] };
    for (const z of b.object.zones) {
      const meta = { id: this.newId('Z'), name: z.name };
      o.zones.push(meta);
      if (z.doc !== null) await this.saveZone(meta.id, z.doc);
    }
    if (o.zones.length === 0) o.zones.push({ id: this.newId('Z'), name: 'Зона 1' });
    this.index.objects.push(o);
    this.index.active = { object: o.id, zone: o.zones[0]!.id };
    await this.persistIndex();
    return o;
  }
}
