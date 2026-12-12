// Чистые правила для метатега viewport (T015).

/** Телефон: сенсорный экран с короткой стороной меньше порога. Так же узнаётся iPhone, прикинувшийся Mac («настольный сайт»). */
export function isNarrowPhone(width: number, height: number, maxTouchPoints: number, maxShortSide: number): boolean {
  return maxTouchPoints > 1 && Math.min(width, height) < maxShortSide;
}

export function viewportContent(ipadView: boolean, width: number): string {
  return ipadView ? `width=${width}, viewport-fit=cover` : 'width=device-width, initial-scale=1, viewport-fit=cover';
}
