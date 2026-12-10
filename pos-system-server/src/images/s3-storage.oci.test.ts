import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { imageStorageFromEnv, productImageKey } from '@pos/core/images';

/**
 * The real OCI adapter against the bucket (#347). Outside the CI: it needs the
 * S3_* variables and writes and deletes one object.
 *
 *   S3_ENDPOINT=… S3_REGION=… S3_BUCKET=… S3_ACCESS_KEY_ID=… S3_SECRET_ACCESS_KEY=… pnpm test:oci
 */
const bucket = imageStorageFromEnv();

describe.skipIf(!bucket)('adaptador de OCI Object Storage (con credenciales)', () => {
  it('sube, lee, comprueba y borra un objeto', async () => {
    if (!bucket) return;
    const key = productImageKey('prueba-347', randomUUID());
    const data = Buffer.from('RIFF\0\0\0\0WEBPprueba');

    expect(await bucket.exists(key)).toBe(false);
    expect(await bucket.get(key)).toBeNull();
    await bucket.put(key, data, 'image/webp');
    try {
      expect(await bucket.exists(key)).toBe(true);
      expect(await bucket.get(key)).toEqual({ data, contentType: 'image/webp' });
    } finally {
      await bucket.delete(key);
    }
    expect(await bucket.exists(key)).toBe(false);
    // Deleting what is not there is not an error.
    await bucket.delete(key);
  });
});
