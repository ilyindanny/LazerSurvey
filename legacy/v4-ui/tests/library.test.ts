import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Library } from '../src/core/library.ts';
import type { Kv, Op } from '../src/core/store.ts';
import { Doc } from '../src/core/doc.ts';

class MemKv implements Kv {
  m = new Map<string, string>();
  async get(k: string) { return this.m.get(k); }
  async keys(prefix: string) { return [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); }
  async batch(ops: Op[]) { for (const op of ops) { if (op.t === 'put') this.m.set(op.k, op.v); else this.m.delete(op.k); } }
}

const opts = { verticalHeights: [100, 1000, 2000], singleHeight: 1000 };

function sampleDoc(): Doc {
  const d = new Doc(opts);
  d.addWall([{ x: 0, y: 0 }, { x: 2000, y: 0 }]);
  d.setLaser({ x: 0, y: 0, theta: 0 });
  const m = d.addPointMarker({ x: 500, y: 0 }, 'blue');
  d.setCell({ point: m.pointIds[0]!, axis: 'b' }, 42);
  return d;
}

test('объект со списком зон: создать, переименовать, открыть заново после перезапуска', async () => {
  const kv = new MemKv();
  const lib = new Library(kv);
  await lib.init();
  const o = await lib.createObject('Квартира Иванова');
  const z2 = await lib.createZone(o.id, 'Кухня');
  await lib.renameZone(o.id, z2.id, 'Кухня-гостиная');
  await lib.renameObject(o.id, 'Иванова, Лесная 5');
  await lib.saveZone(o.zones[0]!.id, sampleDoc().toJSON());

  const again = new Library(kv); // «перезапуск»
  await again.init();
  assert.equal(again.index.objects.length, 1);
  assert.equal(again.object(o.id).name, 'Иванова, Лесная 5');
  assert.deepEqual(again.object(o.id).zones.map(z => z.name), ['Зона 1', 'Кухня-гостиная']);
  assert.deepEqual(again.index.active, { object: o.id, zone: z2.id });
  const json = await again.loadZone(o.zones[0]!.id);
  const d = Doc.fromJSON(json!, opts);
  assert.equal(d.model.solve().get(d.markers[0]!.pointIds[0]!)!.b.value, 42);
});

test('бэкап: выгрузка на одном устройстве, загрузка на другом без потерь', async () => {
  const a = new Library(new MemKv());
  await a.init();
  const o = await a.createObject('Объект А', 'Прихожая');
  const z = await a.createZone(o.id, 'Спальня');
  const d1 = sampleDoc();
  const d2 = sampleDoc();
  d2.addPointMarker({ x: 900, y: 0 }, 'green');
  await a.saveZone(o.zones[0]!.id, d1.toJSON());
  await a.saveZone(z.id, d2.toJSON());
  const file = await a.exportObject(o.id);

  const b = new Library(new MemKv()); // другое устройство
  await b.init();
  const copy = await b.importObject(file);
  assert.equal(copy.name, 'Объект А');
  assert.deepEqual(copy.zones.map(x => x.name), ['Прихожая', 'Спальня']);
  assert.equal(await b.loadZone(copy.zones[0]!.id), d1.toJSON());
  assert.equal(await b.loadZone(copy.zones[1]!.id), d2.toJSON());
  assert.deepEqual(b.index.active, { object: copy.id, zone: copy.zones[0]!.id });
});

test('загрузка бэкапа в то же устройство ничего не затирает', async () => {
  const lib = new Library(new MemKv());
  await lib.init();
  const o = await lib.createObject('Объект');
  await lib.saveZone(o.zones[0]!.id, sampleDoc().toJSON());
  const file = await lib.exportObject(o.id);
  const copy = await lib.importObject(file);
  assert.equal(lib.index.objects.length, 2);
  assert.notEqual(copy.id, o.id);
  assert.notEqual(copy.zones[0]!.id, o.zones[0]!.id);
  assert.equal(copy.name, 'Объект (загружен)');
  assert.ok(await lib.loadZone(o.zones[0]!.id));
});

test('мусорный файл не принимается и ничего не меняет', async () => {
  const lib = new Library(new MemKv());
  await lib.init();
  await assert.rejects(lib.importObject('не json'), /не похож/);
  await assert.rejects(lib.importObject('{"format":"другое"}'), /не похож/);
  assert.equal(lib.index.objects.length, 0);
});

test('зона без записанного документа: загружать нечего', async () => {
  const lib = new Library(new MemKv());
  await lib.init();
  const o = await lib.createObject('Пустой');
  assert.equal(await lib.loadZone(o.zones[0]!.id), null);
  const file = await lib.exportObject(o.id);
  const other = new Library(new MemKv());
  await other.init();
  const copy = await other.importObject(file);
  assert.equal(await other.loadZone(copy.zones[0]!.id), null);
});
