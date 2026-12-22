import { DiskImageStorage, imageStorageFromEnv, type ImageStorage } from '@pos/core/images';

type Env = Partial<Record<string, string | undefined>>;

export function apiImageStorageFromEnv(env: Env = process.env): ImageStorage | null {
  const bucket = imageStorageFromEnv(env);
  if (bucket) return bucket;
  const dir = env.UPLOADS_DIR?.trim();
  return dir ? new DiskImageStorage(dir) : null;
}
