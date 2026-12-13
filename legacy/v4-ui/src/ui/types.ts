// Общие типы и настройки интерфейса.
import defaults from '../config/defaults.json';
import theme from '../config/theme.json';
import type { Brush, Cell } from '../core/doc.ts';
import type { Axis } from '../core/types.ts';

export type Tool = 'select' | 'wall' | 'laser' | 'point' | 'vector';
export type Focus = { kind: 'cell'; cell: Cell } | { kind: 'header'; marker: string; axis: Axis } | { kind: 'vgroup'; group: string } | { kind: 'vlen'; vector: string }
  | { kind: 'slot'; index: number } | { kind: 'wallh' } | null;
export type BrushX = Brush | 'floor';
export type View = 'plan' | 'front';
export type DragKind = 'pan' | 'marker' | 'laser' | 'rotate' | 'pinch' | 'vec' | 'fpan' | 'fpoint' | 'box' | 'tap' | 'fbox';
export type Colors = typeof theme.light;

export const docOpts = {
  verticalHeights: defaults.verticalHeightsMm,
  singleHeight: defaults.singleHeightMm,
  fallbackHorizon: defaults.fallbackHorizonMm,
  wallHeight: defaults.wallHeightMm,
  vectorSetsRequest: defaults.vectorSetsRequest,
};
