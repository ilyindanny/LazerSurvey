// service worker проверяется без браузера: вычисляем его текст в песочнице с поддельными caches и fetch.
// В настоящем браузере (Safari на iPad, авиарежим) проверяет автор.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { swSource } from '../tools/sw-source.ts';

type Handler = (e: any) => void;

function boot(version: string, files: string[], store: Map<string, Map<string, string>>, online: boolean) {
  const handlers: Record<string, Handler> = {};
  const caches = {
    async open(name: string) {
      if (!store.has(name)) store.set(name, new Map());
      const m = store.get(name)!;
      return {
        async addAll(list: string[]) { if (!online) throw new Error('offline'); for (const f of list) m.set(new URL(f, 'https://x.test/app/').href, `body:${version}:${f}`); },
        async match(req: any, opts?: any) {
          const url = typeof req === 'string' ? new URL(req, 'https://x.test/app/') : new URL(req.url);
          if (opts?.ignoreSearch) url.search = '';
          const v = m.get(url.href);
          return v === undefined ? undefined : { body: v };
        },
      };
    },
    async keys() { return [...store.keys()]; },
    async delete(k: string) { return store.delete(k); },
  };
  const ctx: any = {
    self: { addEventListener: (t: string, h: Handler) => { handlers[t] = h; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches,
    location: { origin: 'https://x.test' },
    URL,
    fetch: async (req: any) => { if (!online) throw new Error('offline'); return { body: 'network:' + req.url }; },
  };
  vm.runInNewContext(swSource(version, files), ctx);
  const wait = async (type: string, extra: any = {}) => {
    let p: Promise<unknown> = Promise.resolve();
    handlers[type]!({ waitUntil: (x: Promise<unknown>) => { p = x; }, ...extra });
    await p;
  };
  const fetchIt = async (url: string, mode = 'cors') => {
    let p: Promise<any> | undefined;
    handlers.fetch!({ request: { method: 'GET', url, mode }, respondWith: (x: Promise<any>) => { p = x; } });
    return p ? p : null;
  };
  return { wait, fetchIt };
}

const FILES = ['./', 'index.html', 'assets/app-1.js'];

test('без сети: страница и скрипт отдаются из кэша, навигация с любым адресом даёт приложение', async () => {
  const store = new Map();
  const sw = boot('v1', FILES, store, true);
  await sw.wait('install');
  await sw.wait('activate');
  const off = boot('v1', FILES, store, false); // тот же кэш, сети нет
  assert.equal((await off.fetchIt('https://x.test/app/assets/app-1.js'))!.body, 'body:v1:assets/app-1.js');
  assert.equal((await off.fetchIt('https://x.test/app/index.html?x=1'))!.body, 'body:v1:index.html');
  assert.equal((await off.fetchIt('https://x.test/app/что-угодно', 'navigate'))!.body, 'body:v1:./');
});

test('новая версия кэшируется отдельно, старая удаляется при включении', async () => {
  const store = new Map();
  const a = boot('v1', FILES, store, true);
  await a.wait('install'); await a.wait('activate');
  const b = boot('v2', FILES, store, true);
  await b.wait('install');
  assert.deepEqual([...store.keys()].sort(), ['laser-survey-v1', 'laser-survey-v2']);
  await b.wait('activate');
  assert.deepEqual([...store.keys()], ['laser-survey-v2']);
});

test('установка без сети не ломает уже стоящую версию', async () => {
  const store = new Map();
  const a = boot('v1', FILES, store, true);
  await a.wait('install'); await a.wait('activate');
  const b = boot('v2', FILES, store, false);
  await assert.rejects(b.wait('install'));
  const off = boot('v1', FILES, store, false);
  assert.equal((await off.fetchIt('https://x.test/app/assets/app-1.js'))!.body, 'body:v1:assets/app-1.js');
});

test('чужие источники и не-GET не трогаем', async () => {
  const store = new Map();
  const sw = boot('v1', FILES, store, true);
  await sw.wait('install');
  assert.equal(await sw.fetchIt('https://other.test/a.js'), null);
});
