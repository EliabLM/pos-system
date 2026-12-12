import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { imageStorageFromEnv, productImageKey } from '@pos/core/images';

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
    await bucket.delete(key);
  });
});
