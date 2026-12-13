import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotStore, checksum } from '../src/shell/store.ts';
import type { Kv, Op } from '../src/shell/store.ts';

/** Хранилище в памяти. Умеет рвать запись: применить часть операций и упасть, или записать обрубок. */
class MemKv implements Kv {
  m = new Map<string, string>();
  crashAfter: number | null = null; // сколько операций из набора успеет примениться
  truncateNextPut = false;
  async get(k: string) { return this.m.get(k); }
  async keys(prefix: string) { return [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); }
  async batch(ops: Op[]) {
    let n = 0;
    for (const op of ops) {
      if (this.crashAfter !== null && n >= this.crashAfter) { this.crashAfter = null; throw new Error('обрыв'); }
      if (op.t === 'put') this.m.set(op.k, this.truncateNextPut ? (this.truncateNextPut = false, op.v.slice(0, Math.floor(op.v.length / 2))) : op.v);
      else this.m.delete(op.k);
      n++;
    }
  }
}

const doc = (n: number) => JSON.stringify({ walls: [], n });

test('запись и загрузка: берётся последний снимок', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'zone:Z1');
  await s.save(doc(1));
  await s.save(doc(2));
  assert.equal((await s.load())!.data, doc(2));
  // новая сессия того же хранилища продолжает нумерацию, не затирая прежнее
  const s2 = new SnapshotStore(kv, 'zone:Z1');
  const seq = await s2.save(doc(3));
  assert.equal(seq, 3);
  assert.equal((await s2.load())!.data, doc(3));
});

test('хранится несколько последних снимков, лишние уходят', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'z', 3);
  for (let i = 1; i <= 7; i++) await s.save(doc(i));
  const h = await s.history();
  assert.deepEqual(h.map(x => x.seq), [7, 6, 5]);
  assert.ok(h.every(x => x.valid));
});

test('обрыв записи не портит прежний снимок', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'z');
  await s.save(doc(1));
  kv.crashAfter = 0; // не успело записаться ничего
  await assert.rejects(s.save(doc(2)));
  assert.equal((await new SnapshotStore(kv, 'z').load())!.data, doc(1));
});

test('обрубок записи (контрольная сумма не сходится): пропускается, грузится прежний', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'z');
  await s.save(doc(1));
  kv.truncateNextPut = true;
  await s.save(doc(2)); // запись «удалась», но файл обрезан
  const fresh = new SnapshotStore(kv, 'z');
  const h = await fresh.history();
  assert.deepEqual(h.map(x => [x.seq, x.valid]), [[2, false], [1, true]]);
  assert.equal((await fresh.load())!.data, doc(1));
});

test('после обрыва следующая запись идёт дальше и всё снова читается', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'z');
  await s.save(doc(1));
  kv.crashAfter = 0;
  await assert.rejects(s.save(doc(2)));
  await s.save(doc(3));
  assert.equal((await s.load())!.data, doc(3));
});

test('записи идут по очереди, даже если вызваны подряд без ожидания', async () => {
  const kv = new MemKv();
  const s = new SnapshotStore(kv, 'z');
  await Promise.all([s.save(doc(1)), s.save(doc(2)), s.save(doc(3))]);
  assert.equal((await s.load())!.data, doc(3));
  assert.deepEqual((await s.history()).map(x => x.seq), [3, 2, 1]);
});

test('пусто: загружать нечего', async () => {
  assert.equal(await new SnapshotStore(new MemKv(), 'z').load(), null);
});

test('контрольная сумма различает близкие строки', () => {
  assert.notEqual(checksum('{"n":1}'), checksum('{"n":2}'));
  assert.equal(checksum('абв'), checksum('абв'));
});
