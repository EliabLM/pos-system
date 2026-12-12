import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isValidKey } from '../../domain/image-keys.js';
import { WEBP, type ImageStorage } from './storage.js';

export interface CopySummary {
  copied: number;
  existing: number;
  deleted: number;
  failed: { key: string; error: string }[];
  ignored: number;
}

async function filesUnder(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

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
