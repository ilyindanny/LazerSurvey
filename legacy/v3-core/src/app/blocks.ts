import type { V2 } from '../core/types.ts';

export type BlockKind = 'sockets' | 'rect_box' | 'gas' | 'light_out' | 'plumbing_1' | 'plumbing_2' | 'plumbing_3';

export interface BlockRules {
  resizableW: boolean;
  resizableH: boolean;
  proportionalOnly?: boolean;
  fixedDepth: number;
  tiltable: false; // Blocks never tilt
}

export interface LibraryBlock {
  id: string;
  kind: BlockKind;
  parentId: string; // wall or parent form
  posOnParent: V2;  // [u, z]
  width: number;
  height: number;
  depth: number;
  socketShape?: 'square' | 'circle';
  socketCount?: number; // 1..6
  socketVertical?: boolean;
  onFloor?: boolean;
  rules: BlockRules;
}

export function createLibraryBlock(
  id: string,
  kind: BlockKind,
  parentId: string,
  posOnParent: V2,
  opts: { socketShape?: 'square' | 'circle'; socketCount?: number; socketVertical?: boolean; onFloor?: boolean } = {}
): LibraryBlock {
  switch (kind) {
    case 'sockets': {
      const count = Math.max(1, Math.min(6, opts.socketCount ?? 1));
      const shape = opts.socketShape ?? 'square';
      const base = shape === 'square' ? 80 : 50;
      const span = base + (count - 1) * 70;
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: opts.socketVertical ? base : span,
        height: opts.socketVertical ? span : base,
        depth: 10,
        socketShape: shape,
        socketCount: count,
        socketVertical: !!opts.socketVertical,
        rules: { resizableW: false, resizableH: false, fixedDepth: 10, tiltable: false },
      };
    }
    case 'rect_box': // Shield / hatch (no separate "Other" or "Hatch")
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 200,
        height: 300,
        depth: 6,
        rules: { resizableW: true, resizableH: true, fixedDepth: 6, tiltable: false },
      };
    case 'gas':
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 100,
        height: opts.onFloor ? 200 : 100,
        depth: 100,
        onFloor: !!opts.onFloor,
        rules: { resizableW: true, resizableH: true, fixedDepth: 100, tiltable: false },
      };
    case 'light_out':
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 100,
        height: 100,
        depth: 100,
        rules: { resizableW: false, resizableH: false, fixedDepth: 100, tiltable: false },
      };
    case 'plumbing_1':
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 60,
        height: 60,
        depth: 20,
        rules: { resizableW: true, resizableH: true, proportionalOnly: true, fixedDepth: 20, tiltable: false },
      };
    case 'plumbing_2':
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 160,
        height: 60,
        depth: 20,
        rules: { resizableW: true, resizableH: false, fixedDepth: 20, tiltable: false },
      };
    case 'plumbing_3':
      return {
        id,
        kind,
        parentId,
        posOnParent,
        width: 200,
        height: 200,
        depth: 20,
        rules: { resizableW: true, resizableH: true, fixedDepth: 20, tiltable: false },
      };
  }
}

/**
 * Stretching sockets block adds/removes sockets in steps of 70 (1..6 max).
 */
export function stretchBlock(b: LibraryBlock, newWidth: number, newHeight: number): void {
  if (b.kind === 'sockets') {
    const base = b.socketShape === 'square' ? 80 : 50;
    const span = b.socketVertical ? newHeight : newWidth;
    const count = Math.max(1, Math.min(6, 1 + Math.round((span - base) / 70)));
    b.socketCount = count;
    const exactSpan = base + (count - 1) * 70;
    b.width = b.socketVertical ? base : exactSpan;
    b.height = b.socketVertical ? exactSpan : base;
    return;
  }
  if (b.rules.proportionalOnly && b.rules.resizableW) {
    const side = Math.max(20, Math.max(newWidth, newHeight));
    b.width = side;
    b.height = side;
    return;
  }
  if (b.rules.resizableW) b.width = Math.max(20, newWidth);
  if (b.rules.resizableH) b.height = Math.max(20, newHeight);
}

/**
 * Vector attached to a library block automatically gets 2 fields: to start and to end of the block.
 */
export function vectorFieldsForBlock(b: LibraryBlock, direction: 'side' | 'bottom'): { startLabel: string; endLabel: string } {
  return direction === 'side'
    ? { startLabel: 'to_start_x', endLabel: 'to_end_x' }
    : { startLabel: 'to_bottom_z', endLabel: 'to_top_z' };
}
