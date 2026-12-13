// Надёжное хранение: снимки с контрольной суммой поверх любого хранилища «ключ — строка».
// Новый снимок пишется отдельным ключом и никогда поверх прежнего, поэтому оборванная запись
// прежних снимков не портит; при загрузке берётся самый свежий снимок, у которого сходится сумма.

export type Op = { t: 'put'; k: string; v: string } | { t: 'del'; k: string };

export interface Kv {
  get(k: string): Promise<string | undefined>;
  /** Набор операций. Настоящее хранилище (IndexedDB) выполняет их одной транзакцией. */
  batch(ops: Op[]): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

export interface Snapshot {
  seq: number;
  savedAt: number;
  data: string;
}

interface Stored { seq: number; savedAt: number; sum: string; data: string }

export function checksum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${s.length.toString(16)}-${h.toString(16)}`;
}

const pad = (n: number) => String(n).padStart(10, '0');

export class SnapshotStore {
  private nextSeq: number | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private kv: Kv;
  readonly name: string;
  private keep: number;
  private now: () => number;

  constructor(kv: Kv, name: string, keep = 8, now: () => number = Date.now) {
    this.kv = kv;
    this.name = name;
    this.keep = keep;
    this.now = now;
  }

  private key(seq: number): string { return `${this.name}/snap/${pad(seq)}`; }

  private async seqs(): Promise<number[]> {
    const keys = await this.kv.keys(`${this.name}/snap/`);
    return keys.map(k => Number(k.slice(k.lastIndexOf('/') + 1))).filter(Number.isFinite).sort((a, b) => a - b);
  }

  /** Записать новый снимок. Записи идут по очереди: одна за другой, в порядке вызова. */
  save(data: string): Promise<number> {
    const run = this.queue.then(() => this.write(data));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(data: string): Promise<number> {
    if (this.nextSeq === null) {
      const all = await this.seqs();
      this.nextSeq = (all[all.length - 1] ?? 0) + 1;
    }
    const seq = this.nextSeq;
    const stored: Stored = { seq, savedAt: this.now(), sum: checksum(data), data };
    const ops: Op[] = [{ t: 'put', k: this.key(seq), v: JSON.stringify(stored) }];
    // лишние старые снимки уходят той же операцией, но после записи нового
    const all = await this.seqs();
    const drop = all.filter(s => s <= seq - this.keep);
    for (const s of drop) ops.push({ t: 'del', k: this.key(s) });
    await this.kv.batch(ops);
    this.nextSeq = seq + 1;
    return seq;
  }

  private async read(seq: number): Promise<Snapshot | null> {
    const raw = await this.kv.get(this.key(seq));
    if (raw === undefined) return null;
    try {
      const o = JSON.parse(raw) as Stored;
      if (typeof o.data !== 'string' || o.seq !== seq || o.sum !== checksum(o.data)) return null;
      return { seq, savedAt: o.savedAt, data: o.data };
    } catch { return null; }
  }

  /** Самый свежий целый снимок; испорченные пропускаются. */
  async load(): Promise<Snapshot | null> {
    const all = await this.seqs();
    for (let i = all.length - 1; i >= 0; i--) {
      const s = await this.read(all[i]!);
      if (s) return s;
    }
    return null;
  }

  /** Список снимков от новых к старым; valid=false — снимок испорчен. */
  async history(): Promise<{ seq: number; savedAt: number | null; valid: boolean }[]> {
    const all = await this.seqs();
    const out: { seq: number; savedAt: number | null; valid: boolean }[] = [];
    for (let i = all.length - 1; i >= 0; i--) {
      const s = await this.read(all[i]!);
      out.push({ seq: all[i]!, savedAt: s ? s.savedAt : null, valid: s !== null });
    }
    return out;
  }

  async snapshot(seq: number): Promise<Snapshot | null> {
    return this.read(seq);
  }
}
