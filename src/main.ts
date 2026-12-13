import './app/style.css';
import appCfg from './config/app.json';
import { App } from './app/app.ts';
import { applyViewport } from './shell/phone.ts';

applyViewport(appCfg.phoneMaxShortSidePx, appCfg.phoneViewportWidth);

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
