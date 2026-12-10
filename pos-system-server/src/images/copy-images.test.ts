import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyImagesToStorage, MemoryImageStorage, type ImageStorage } from '@pos/core/images';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER = '0193a1b2-c3d4-7e5f-8a9b-ffffffffffff';
const A = `${ORG}/products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const B = `${ORG}/products/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const C = `${OTHER}/products/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;

describe('copiar las imágenes del volumen al bucket', () => {
  let root: string;

  const file = async (key: string, content: string) => {
    await mkdir(path.dirname(path.join(root, key)), { recursive: true });
    await writeFile(path.join(root, key), content);
  };

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'pos-347-'));
    await file(A, 'imagen A');
    await file(B, 'imagen B');
    await file(C, 'imagen C');
    // Not images of the shape the server generates: left alone.
    await file(`${ORG}/products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp.1234.tmp`, 'a medias');
    await file('notas.txt', 'x');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('copia cada imagen con su misma clave y cuenta lo copiado', async () => {
    const bucket = new MemoryImageStorage();

    const summary = await copyImagesToStorage(root, bucket);

    expect(summary).toEqual({ copied: 3, existing: 0, failed: [], ignored: 2 });
    expect((await bucket.get(B))?.data.toString()).toBe('imagen B');
    expect((await bucket.get(C))?.contentType).toBe('image/webp');
  });

  it('es idempotente: una segunda vuelta no copia nada y no pisa lo que ya está', async () => {
    const bucket = new MemoryImageStorage();
    await bucket.put(A, Buffer.from('ya en el bucket'), 'image/webp');

    const first = await copyImagesToStorage(root, bucket);
    const second = await copyImagesToStorage(root, bucket);

    expect(first).toMatchObject({ copied: 2, existing: 1 });
    expect(second).toMatchObject({ copied: 0, existing: 3, failed: [] });
    expect((await bucket.get(A))?.data.toString()).toBe('ya en el bucket');
  });

  it('una imagen que falla no detiene las demás y queda en el resumen', async () => {
    const memory = new MemoryImageStorage();
    const flaky: ImageStorage = {
      exists: (key) => memory.exists(key),
      get: (key) => memory.get(key),
      delete: (key) => memory.delete(key),
      put: async (key, data, type) => {
        if (key === B) throw new Error('red caída');
        await memory.put(key, data, type);
      },
    };

    const summary = await copyImagesToStorage(root, flaky);

    expect(summary).toMatchObject({ copied: 2, existing: 0, failed: [{ key: B, error: 'red caída' }] });
  });

  it('nunca borra ni cambia los archivos del volumen', async () => {
    await copyImagesToStorage(root, new MemoryImageStorage());

    expect(await readFile(path.join(root, A), 'utf8')).toBe('imagen A');
  });
});
