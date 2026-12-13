// Хранилище «ключ — строка» поверх IndexedDB. Набор операций — одна транзакция: либо всё, либо ничего.
import type { Kv, Op } from './store.ts';

// Своя база у нового приложения: данные старого (база «laser-survey») не смешиваются с новыми.
const DB_NAME = 'laser-survey-app';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class IdbKv implements Kv {
  private db: Promise<IDBDatabase> = open();

  async get(k: string): Promise<string | undefined> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(k);
      r.onsuccess = () => resolve(r.result as string | undefined);
      r.onerror = () => reject(r.error);
    });
  }

  async batch(ops: Op[]): Promise<void> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      for (const op of ops) { if (op.t === 'put') st.put(op.v, op.k); else st.delete(op.k); }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('транзакция отменена'));
    });
  }

  async keys(prefix: string): Promise<string[]> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys(IDBKeyRange.bound(prefix, prefix + '￿'));
      r.onsuccess = () => resolve((r.result as IDBValidKey[]).map(String));
      r.onerror = () => reject(r.error);
    });
  }
}

/** Просит браузер не вычищать данные приложения; Safari считает «Домой»-иконку постоянным местом. */
export async function requestPersistent(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
