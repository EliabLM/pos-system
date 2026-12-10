import { S3ImageStorage, type S3Config } from './s3-storage.js';

/** The variables of the bucket, the same in the web and the API. */
export const S3_VARIABLES = ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const;

type Env = Partial<Record<string, string | undefined>>;

/**
 * The bucket's configuration: all five variables, or none (`null`: the entry
 * keeps working without the bucket and says so). Some but not all is a
 * mistake of the deployment, never silently ignored.
 */
export function s3ConfigFromEnv(env: Env = process.env): S3Config | null {
  const present = S3_VARIABLES.filter((name) => (env[name] ?? '').trim() !== '');
  if (present.length === 0) return null;
  if (present.length < S3_VARIABLES.length) {
    const missing = S3_VARIABLES.filter((name) => !present.includes(name));
    throw new Error(`Almacenamiento de imágenes incompleto: faltan ${missing.join(', ')}`);
  }
  const value = (name: (typeof S3_VARIABLES)[number]) => (env[name] ?? '').trim();
  return {
    endpoint: value('S3_ENDPOINT'),
    region: value('S3_REGION'),
    bucket: value('S3_BUCKET'),
    accessKeyId: value('S3_ACCESS_KEY_ID'),
    secretAccessKey: value('S3_SECRET_ACCESS_KEY'),
  };
}

/** The bucket of the environment, or `null` when it is not configured. */
export function imageStorageFromEnv(env: Env = process.env): S3ImageStorage | null {
  const config = s3ConfigFromEnv(env);
  return config ? new S3ImageStorage(config) : null;
}
