import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { S3ImageStorage } from '@pos/core/images';

const KEY = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b/products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp';

interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

const SECOND = KEY.replace(/a{8}-/, 'cccccccc-');

/** The bucket listed in two pages: an image in each, and what is not an image. */
function listPage(page: number): string {
  const entry = (key: string) => `<Contents><Key>${key}</Key><LastModified>2026-12-01T10:00:00.000Z</LastModified></Contents>`;
  const body =
    page === 0
      ? `${entry(KEY)}${entry(`${KEY}.deleted`)}<IsTruncated>true</IsTruncated><NextContinuationToken>1</NextContinuationToken>`
      : `${entry(SECOND)}${entry('notas.txt')}<IsTruncated>false</IsTruncated>`;
  return `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>${body}</ListBucketResult>`;
}

/** A stand-in for the bucket's S3 API: what OCI receives is what this records. */
describe('adaptador S3 hacia OCI (sin red)', () => {
  const objects = new Map<string, Buffer>();
  const seen: Seen[] = [];
  let server: Server;
  let storage: S3ImageStorage;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers });
        const path = (req.url ?? '').split('?')[0] ?? '';
        const object = objects.get(path);
        const query = new URL(req.url ?? '', 'http://bucket').searchParams;
        if (query.get('list-type') === '2') {
          res.writeHead(200, { 'content-type': 'application/xml' });
          res.end(listPage(Number(query.get('continuation-token') ?? 0)));
        } else if (req.method === 'PUT') {
          objects.set(path, Buffer.concat(chunks));
          res.writeHead(200, { etag: '"x"' }).end();
        } else if (req.method === 'DELETE') {
          objects.delete(path);
          res.writeHead(204).end();
        } else if (!object) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end(req.method === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code><Message>No existe</Message></Error>');
        } else {
          res.writeHead(200, { 'content-type': 'image/webp', 'content-length': object.length });
          res.end(req.method === 'HEAD' ? undefined : object);
        }
      });
    });
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    storage = new S3ImageStorage({
      endpoint: `http://127.0.0.1:${port}`,
      region: 'sa-bogota-1',
      bucket: 'pos-imagenes',
      accessKeyId: 'clave',
      secretAccessKey: 'secreto',
    });
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it('escribe con la ruta del bucket (path-style), firmado y sin checksums CRC que OCI rechaza', async () => {
    await storage.put(KEY, Buffer.from('webp'), 'image/webp');

    const put = seen.find((request) => request.method === 'PUT');
    expect(put?.url.split('?')[0]).toBe(`/pos-imagenes/${KEY}`);
    expect(put?.headers['content-type']).toBe('image/webp');
    expect(put?.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=clave\/\d{8}\/sa-bogota-1\/s3\//);
    expect(Object.keys(put?.headers ?? {}).filter((name) => name.startsWith('x-amz-checksum'))).toEqual([]);
    expect(put?.headers['content-encoding']).toBeUndefined();
  });

  it('lee, comprueba y borra', async () => {
    expect(await storage.get(KEY)).toEqual({ data: Buffer.from('webp'), contentType: 'image/webp' });
    expect(await storage.exists(KEY)).toBe(true);

    await storage.delete(KEY);

    expect(await storage.exists(KEY)).toBe(false);
    expect(await storage.get(KEY)).toBeNull();
  });

  it('al borrar deja en el bucket la marca de borrada', async () => {
    const other = KEY.replace(/a{8}-/, 'bbbbbbbb-');
    await storage.put(other, Buffer.from('webp'), 'image/webp');
    expect(await storage.wasDeleted(other)).toBe(false);

    await storage.delete(other);

    expect(await storage.wasDeleted(other)).toBe(true);
    expect([...objects.keys()]).toContain(`/pos-imagenes/${other}.deleted`);
    expect([...objects.keys()]).not.toContain(`/pos-imagenes/${other}`);
  });

  it('lista todas las imágenes, página por página, sin lo que no es imagen', async () => {
    const listed = [];
    for await (const image of storage.list()) listed.push(image);

    const lastModified = new Date('2026-12-01T10:00:00.000Z');
    expect(listed).toEqual([
      { key: KEY, lastModified },
      { key: SECOND, lastModified },
    ]);
  });

  it('nunca pide una clave que no es de imagen', async () => {
    await expect(storage.get('../secreto')).rejects.toThrow('Invalid storage key');
  });
});
