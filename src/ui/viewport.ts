// Отдалённый вид на телефоне (T015): страница рисуется в раскладе iPad, Safari уменьшает её под экран.
import defaults from '../config/defaults.json';
import { isNarrowPhone, viewportContent } from '../core/viewport.ts';

const KEY = 'laser-survey-ipad-view';

export const phone = (): boolean => isNarrowPhone(screen.width, screen.height, navigator.maxTouchPoints, defaults.phoneMaxShortSidePx);

/** Выбор хранится на устройстве; по умолчанию на узком экране включено. */
export function ipadView(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

export function setIpadView(on: boolean): void {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* без хранилища выбор живёт до перезагрузки */ }
  applyViewport(on);
}

export function applyViewport(on = ipadView()): void {
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta && phone()) meta.setAttribute('content', viewportContent(on, defaults.phoneViewportWidth));
}
