import './ui/style.css';
import { App } from './ui/app.ts';
import { applyViewport } from './ui/viewport.ts';

applyViewport();

const root = document.getElementById('app');
if (root) {
  App.start(root).then(app => { (window as unknown as { __app: App }).__app = app; }).catch(err => {
    root.textContent = `Не удалось открыть хранилище: ${(err as Error).message}`;
  });
}

// Работа без сети: service worker только в собранной версии (в dev он мешал бы горячей перезагрузке)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* без https service worker недоступен */ });
  });
}
