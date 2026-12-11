/** Оси точки в системе лазера (мм): b — синяя (глубина от фронтального луча), g — зелёная (вдоль фронтальной стены), h — высота. */
export type Axis = 'b' | 'g' | 'h';
export type V3 = [number, number, number];

/** Откуда число по оси: ввёл автор (своим числом, шапкой или вектором) или дало поле. Решение 018. */
export type Origin = 'author' | 'field';

export const AXES: readonly Axis[] = ['b', 'g', 'h'];
export const AXIS_INDEX: Record<Axis, number> = { b: 0, g: 1, h: 2 };
export const isPlanar = (a: Axis): boolean => a === 'b' || a === 'g';
export const crossAxis = (a: Axis): Axis | null => (a === 'b' ? 'g' : a === 'g' ? 'b' : null);
