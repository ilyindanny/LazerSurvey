import type { PhotoRef } from '../core/export_json.ts';

export function buildOrderedPhotoList(selectedFiles: { originalName: string; scene: string }[]): PhotoRef[] {
  return selectedFiles.map((f, idx) => {
    const num = String(idx + 1).padStart(3, '0');
    const safeScene = f.scene.replace(/[^\p{L}\p{N}_-]+/gu, '_');
    const ext = f.originalName.includes('.') ? f.originalName.slice(f.originalName.lastIndexOf('.')) : '.jpg';
    return {
      index: num,
      scene: f.scene,
      filename: `${num}-${safeScene}${ext}`,
    };
  });
}

export interface SyncRecord<T> {
  id: string;
  version: number;
  label?: string;
  data: T;
}

/**
 * Never silently merges conflicting offline edits: keeps both versions and marks the older one.
 */
export function resolveSyncConflict<T>(local: SyncRecord<T>, remote: SyncRecord<T>): SyncRecord<T>[] {
  if (local.version === remote.version) return [local];
  const newer = local.version > remote.version ? local : remote;
  const older = local.version > remote.version ? remote : local;
  return [
    newer,
    { ...older, id: `${older.id}_device_copy`, label: 'копия с устройства' },
  ];
}
