import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
  DiskImageStorage,
  FallbackImageStorage,
  MemoryImageStorage,
  S3ImageStorage,
  type StoredImage,
  detectImageType,
} from '@pos/core/images';
import { createStorageFromEnv, isValidKey, productImageKey, productImagePath } from '../storage';
import { discardUnusedProductImage, isOrgProductImage } from '@pos/core/product-writes';
import { webProductImages } from './product-image-refs';

const ORG_A = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const ORG_B = '0193a1b2-c3d4-7e5f-8a9b-ffffffffffff';

class MemoryStorage extends MemoryImageStorage {
  readonly objects = new Map<string, StoredImage>();
  override async put(key: string, data: Buffer, contentType: string) {
    await super.put(key, data, contentType);
    this.objects.set(key, { data, contentType });
  }
  override async delete(key: string) {
    await super.delete(key);
    this.objects.delete(key);
  }
}

const ownerA = { userId: 'owner-a', organizationId: ORG_A, role: 'OWNER', storeId: null } as const;
const unusedImages = { product: { count: async () => 0 } } as unknown as Parameters<typeof discardUnusedProductImage>[0];

test('detectImageType usa magic bytes, no extensión', async () => {
  const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#f00' } }).jpeg().toBuffer();
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#0f0' } }).png().toBuffer();
  const webp = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#00f' } }).webp().toBuffer();
  const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#00f' } }).gif().toBuffer();
  assert.equal(detectImageType(jpeg), 'jpeg');
  assert.equal(detectImageType(png), 'png');
  assert.equal(detectImageType(webp), 'webp');
  assert.equal(detectImageType(gif), null);
  assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageType(Buffer.from('hola')), null);
});

test('claves: solo <organización>/products/<nombre>.webp; rechaza path traversal y formatos no esperados', () => {
  for (const bad of ['../x.webp', 'a/../b.webp', '/etc/passwd', 'a/..%2fb.webp', 'a\\b.webp', 'a/b.png', 'a/.b.webp', 'x.webp', '', `${ORG_A}/otra/abc.webp`, `${ORG_A}/products/sub/abc.webp`]) {
    assert.equal(isValidKey(bad), false, bad);
  }
  assert.equal(isValidKey(`${ORG_A}/products/abc.webp`), true);
  assert.throws(() => productImageKey('../etc', 'x'));
});

test('DiskImageStorage (el volumen): put/get/delete dentro de la carpeta y sin traversal', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'pos-uploads-'));
  try {
    const storage = new DiskImageStorage(dir);
    const key = productImageKey(ORG_A, 'img1');
    await storage.put(key, Buffer.from('data'), 'image/webp');
    assert.deepEqual(await readdir(path.join(dir, ORG_A, 'products')), ['img1.webp']);
    const got = await storage.get(key);
    assert.equal(got?.data.toString(), 'data');
    assert.equal(got?.contentType, 'image/webp');
    assert.equal(await storage.exists(key), true);
    await assert.rejects(storage.get('../outside.webp'));
    await assert.rejects(storage.put('a/../../outside.webp', Buffer.from('x'), 'image/webp'));
    await storage.delete(key);
    assert.equal(await storage.get(key), null);
    await storage.delete(key);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('bucket con el volumen de respaldo: lee lo que falta copiar, escribe y borra solo en el bucket', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'pos-uploads-'));
  try {
    const old = productImageKey(ORG_A, 'vieja');
    await mkdir(path.join(dir, ORG_A, 'products'), { recursive: true });
    await writeFile(path.join(dir, old), 'en el volumen');
    const bucket = new MemoryStorage();
    const storage = new FallbackImageStorage(bucket, new DiskImageStorage(dir));

    assert.equal((await storage.get(old))?.data.toString(), 'en el volumen');
    const fresh = productImageKey(ORG_A, 'nueva');
    await storage.put(fresh, Buffer.from('nueva'), 'image/webp');
    assert.ok(bucket.objects.has(fresh));
    assert.deepEqual(await readdir(path.join(dir, ORG_A, 'products')), ['vieja.webp']);

    await storage.delete(old);
    assert.equal(await readFile(path.join(dir, old), 'utf8'), 'en el volumen', 'el volumen no se toca');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const S3 = {
  S3_ENDPOINT: 'https://namespace.compat.objectstorage.sa-bogota-1.oraclecloud.com',
  S3_REGION: 'sa-bogota-1',
  S3_BUCKET: 'pos-imagenes',
  S3_ACCESS_KEY_ID: 'clave',
  S3_SECRET_ACCESS_KEY: 'secreto',
};

test('almacenamiento según el entorno: bucket, bucket con volumen, o el volumen de antes', () => {
  assert.ok(createStorageFromEnv({ NODE_ENV: 'production', ...S3 }) instanceof S3ImageStorage);
  assert.ok(createStorageFromEnv({ NODE_ENV: 'production', UPLOADS_DIR: '/app/uploads', ...S3 }) instanceof FallbackImageStorage);
  assert.ok(createStorageFromEnv({ NODE_ENV: 'production', UPLOADS_DIR: '/app/uploads' }) instanceof DiskImageStorage);
  assert.throws(() => createStorageFromEnv({ NODE_ENV: 'production' }), /S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY \(or UPLOADS_DIR\)/);
  assert.throws(() => createStorageFromEnv({ NODE_ENV: 'production', UPLOADS_DIR: '/app/uploads', S3_BUCKET: 'x' }), /faltan S3_ENDPOINT/);
});

test('referencias: un producto solo usa y borra imágenes de su organización', async () => {
  const storage = new MemoryStorage();
  const keyA = productImageKey(ORG_A, 'a1');
  const keyB = productImageKey(ORG_B, 'b1');
  await storage.put(keyA, Buffer.from('a'), 'image/webp');
  await storage.put(keyB, Buffer.from('b'), 'image/webp');

  assert.equal(isOrgProductImage(productImagePath(keyA), ORG_A), true);
  assert.equal(isOrgProductImage(productImagePath(keyB), ORG_A), false);
  assert.equal(isOrgProductImage('https://evil.example/x.webp', ORG_A), false);
  assert.equal(isOrgProductImage('/api/images/../../etc/passwd', ORG_A), false);

  await discardUnusedProductImage(unusedImages, ownerA, productImagePath(keyB), storage);
  assert.ok(storage.objects.has(keyB), 'no borra imágenes de otra organización');
  await discardUnusedProductImage(unusedImages, ownerA, productImagePath(keyA), storage);
  assert.ok(!storage.objects.has(keyA));
});

test('producto sin imagen no necesita el almacenamiento', async () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { NODE_ENV: env.NODE_ENV, UPLOADS_DIR: env.UPLOADS_DIR };
  env.NODE_ENV = 'production';
  delete env.UPLOADS_DIR;
  try {
    await discardUnusedProductImage(unusedImages, ownerA, null, webProductImages);
    await discardUnusedProductImage(unusedImages, ownerA, undefined, webProductImages);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
  }
});
