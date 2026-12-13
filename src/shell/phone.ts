// Отдалённый вид на телефоне: страница рисуется в раскладе планшета, Safari уменьшает её под экран.

/** Телефон: сенсорный экран с короткой стороной меньше порога. Так же узнаётся iPhone, прикинувшийся Mac («настольный сайт»). */
export function isNarrowPhone(width: number, height: number, maxTouchPoints: number, maxShortSide: number): boolean {
  return maxTouchPoints > 1 && Math.min(width, height) < maxShortSide;
}

export function viewportContent(wide: boolean, width: number): string {
  return wide ? `width=${width}, viewport-fit=cover` : 'width=device-width, initial-scale=1, viewport-fit=cover';
}

/** На узком экране — раскладка планшета шириной width, уменьшенная под экран. */
export function applyViewport(maxShortSide: number, width: number): void {
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta && isNarrowPhone(screen.width, screen.height, navigator.maxTouchPoints, maxShortSide)) meta.setAttribute('content', viewportContent(true, width));
}
