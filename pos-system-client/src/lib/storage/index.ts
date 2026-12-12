import path from 'node:path';
import {
  DiskImageStorage,
  FallbackImageStorage,
  S3_VARIABLES,
  imageStorageFromEnv,
  type ImageStorage,
} from '@pos/core/images';

export {
  isOrgProductImageKey,
  isValidKey,
  keyFromProductImagePath,
  productImageKey,
  productImagePath,
  type ImageStorage,
} from '@pos/core/images';

type Env = Partial<Record<string, string | undefined>>;

export function createStorageFromEnv(env: Env = process.env): ImageStorage {
  const bucket = imageStorageFromEnv(env);
  const production = env.NODE_ENV === 'production';
  const dir = env.UPLOADS_DIR || (production ? undefined : path.join(process.cwd(), '.uploads'));
  if (bucket) return dir ? new FallbackImageStorage(bucket, new DiskImageStorage(dir)) : bucket;
  if (!dir) {
    throw new Error(`Image storage is not configured: set ${S3_VARIABLES.join(', ')} (or UPLOADS_DIR)`);
  }
  if (production) {
    console.warn(`Imágenes en el disco (${dir}): faltan las variables ${S3_VARIABLES.join(', ')} del bucket.`);
  }
  return new DiskImageStorage(dir);
}

let instance: ImageStorage | null = null;

export function getStorage(): ImageStorage {
  instance ??= createStorageFromEnv();
  return instance;
}
