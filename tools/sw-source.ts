/** Текст service worker для сборки. Вынесен отдельно, чтобы его можно было проверить тестом без браузера. */
export function swSource(version: string, files: string[]): string {
  return `// сгенерировано сборкой
const VERSION = ${JSON.stringify(version)};
const CACHE = 'laser-survey-' + VERSION;
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (e) => {
  // новая версия кладётся в свой кэш и включается сразу; открытая страница продолжает работать на загруженном коде
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('laser-survey-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const index = await c.match('./');
        if (index) return index;
      }
      return fetch(req);
    })
  );
});
`;
}
