import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isValidKey } from '../../domain/image-keys.js';
import { WEBP, type ImageStorage } from './storage.js';

export interface CopySummary {
  copied: number;
  /** Already in the bucket: left as it is. */
  existing: number;
  /** Deleted since: not brought back. */
  deleted: number;
  failed: { key: string; error: string }[];
  /** Files that are not an image key (temporary files, notes): not copied. */
  ignored: number;
}

/** Every file under `root`, as a path relative to it with `/`. */
async function filesUnder(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

/**
 * Copies the images of the volume (`root`, the old `UPLOADS_DIR`) to the
 * bucket with the same keys (#347). Idempotent: what already exists is not
 * written again, and what was deleted is not brought back. It only reads the volume, never changes or deletes it. One
 * failure does not stop the rest; it stays in the summary.
 */
export async function copyImagesToStorage(
  root: string,
  target: ImageStorage,
  onProgress?: (key: string, result: 'copied' | 'existing' | 'deleted' | 'failed') => void,
): Promise<CopySummary> {
  const summary: CopySummary = { copied: 0, existing: 0, deleted: 0, failed: [], ignored: 0 };
  for (const key of await filesUnder(root)) {
    if (!isValidKey(key)) {
      summary.ignored += 1;
      continue;
    }
    try {
      if (await target.exists(key)) {
        summary.existing += 1;
        onProgress?.(key, 'existing');
        continue;
      }
      if (await target.wasDeleted(key)) {
        summary.deleted += 1;
        onProgress?.(key, 'deleted');
        continue;
      }
      await target.put(key, await readFile(path.join(root, key)), WEBP);
      summary.copied += 1;
      onProgress?.(key, 'copied');
    } catch (error) {
      summary.failed.push({ key, error: error instanceof Error ? error.message : String(error) });
      onProgress?.(key, 'failed');
    }
  }
  return summary;
}
