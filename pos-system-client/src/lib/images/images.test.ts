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
  createImageUploadQuota,
  S3ImageStorage,
  type StoredImage,
  detectImageType,
  MAX_IMAGE_DIMENSION,
  TARGET_OUTPUT_BYTES,
} from '@pos/core/images';
import { createStorageFromEnv, isValidKey, productImageKey, productImagePath } from '../storage';
import { handleProductImageUpload, type UploadAccess } from './upload-product-image';
import { discardUnusedProductImage, isOrgProductImage } from '@pos/core/product-writes';
import { webProductImages } from './product-image-refs';

const ORG_A = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const ORG_B = '0193a1b2-c3d4-7e5f-8a9b-ffffffffffff';

/** The memory storage of the core, with what it holds at hand for the assertions. */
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

const admin = async (): Promise<UploadAccess> => ({ actor: { organizationId: ORG_A, role: 'OWNER' } });

const ownerA = { userId: 'owner-a', organizationId: ORG_A, role: 'OWNER', storeId: null } as const;
/** No product references any image. */
const unusedImages = { product: { count: async () => 0 } } as unknown as Parameters<typeof discardUnusedProductImage>[0];

// Serialized multipart body + headers, like a browser sends it.
async function multipart(data: Uint8Array, name = 'foto.jpg', type = 'image/jpeg') {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(data)], name, { type }));
  const encoded = new Response(form);
  return { body: new Uint8Array(await encoded.arrayBuffer()), contentType: encoded.headers.get('content-type') ?? '' };
}

async function uploadRequest(data: Uint8Array, name = 'foto.jpg', type = 'image/jpeg'): Promise<Request> {
  const { body, contentType } = await multipart(data, name, type);
  return new Request('http://localhost/api/images', {
    method: 'POST',
    headers: { 'content-type': contentType, 'content-length': String(body.length) },
    body,
  });
}

// Photo-like image (gradients + grain) so compression has real work to do.
async function noisyPng(width: number, height: number, grain = 24): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 42;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const n = (seed % (grain * 2 + 1)) - grain;
      const i = (y * width + x) * 3;
      raw[i] = Math.max(0, Math.min(255, (x * 255) / width + n));
      raw[i + 1] = Math.max(0, Math.min(255, (y * 255) / height + n));
      raw[i + 2] = Math.max(0, Math.min(255, 128 + 100 * Math.sin(x / 40) * Math.cos(y / 60) + n));
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
}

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

test('ADMIN o sin sesión no pueden subir; no se escribe nada', async () => {
  const storage = new MemoryStorage();
  const png = await noisyPng(10, 10);
  const seller = async (): Promise<UploadAccess> => ({ actor: { organizationId: ORG_A, role: 'ADMIN' } });
  const forbidden = async (): Promise<UploadAccess> => ({ status: 403 });
  const anonymous = async (): Promise<UploadAccess> => ({ status: 401 });
  assert.equal((await handleProductImageUpload(await uploadRequest(png), { getActor: seller, storage: () => storage })).status, 403);
  assert.equal((await handleProductImageUpload(await uploadRequest(png), { getActor: forbidden, storage: () => storage })).status, 403);
  assert.equal((await handleProductImageUpload(await uploadRequest(png), { getActor: anonymous, storage: () => storage })).status, 401);
  assert.equal(storage.objects.size, 0);
});

test('archivo mayor del límite → 413', async () => {
  const storage = new MemoryStorage();
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2048)]);
  const result = await handleProductImageUpload(await uploadRequest(big), { getActor: admin, storage: () => storage, maxBytes: 1024 });
  assert.equal(result.status, 413);

  const declared = new Request('http://localhost/api/images', {
    method: 'POST',
    headers: { 'content-length': String(50 * 1024 * 1024), 'content-type': 'multipart/form-data; boundary=x' },
    body: 'x',
  });
  assert.equal((await handleProductImageUpload(declared, { getActor: admin, storage: () => storage, maxBytes: 1024 })).status, 413);
  assert.equal(storage.objects.size, 0);
});

test('sin Content-Length → 411; Content-Length falso no evita el tope de lectura → 413', async () => {
  const storage = new MemoryStorage();
  const png = await noisyPng(10, 10);
  const { body, contentType } = await multipart(png);

  const chunked = new Request('http://localhost/api/images', { method: 'POST', headers: { 'content-type': contentType }, body });
  assert.equal(chunked.headers.get('content-length'), null);
  assert.equal((await handleProductImageUpload(chunked, { getActor: admin, storage: () => storage })).status, 411);

  const big = await multipart(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200 * 1024)]));
  const lying = new Request('http://localhost/api/images', {
    method: 'POST',
    headers: { 'content-type': big.contentType, 'content-length': '100' },
    body: big.body,
  });
  assert.equal((await handleProductImageUpload(lying, { getActor: admin, storage: () => storage, maxBytes: 1024 })).status, 413);
  assert.equal(storage.objects.size, 0);
});

test('pasado el límite por organización → 429 con Retry-After y no se guarda nada', async () => {
  const storage = new MemoryStorage();
  const png = await noisyPng(10, 10);
  const quota = createImageUploadQuota(2);
  const upload = async (organizationId: string) =>
    handleProductImageUpload(await uploadRequest(png, 'foto.png', 'image/png'), {
      getActor: async () => ({ actor: { organizationId, role: 'OWNER' } }),
      storage: () => storage,
      quota,
    });
  assert.equal((await upload(ORG_A)).status, 201);
  assert.equal((await upload(ORG_A)).status, 201);

  const over = await upload(ORG_A);

  assert.equal(over.status, 429);
  assert.equal(over.body.message, 'Se alcanzó el límite de 2 imágenes por hora. Espera antes de subir otra');
  assert.ok(Number(over.headers?.['retry-after']) > 3500);
  assert.equal(storage.objects.size, 2);
  assert.equal((await upload(ORG_B)).status, 201);
});

test('sin otro contador, la web aplica 60 subidas por hora a cada organización', async () => {
  const organization = '0193a1b2-c3d4-7e5f-8a9b-eeeeeeeeeeee';
  const upload = async () =>
    handleProductImageUpload(await uploadRequest(Buffer.from('no es imagen')), {
      getActor: async () => ({ actor: { organizationId: organization, role: 'OWNER' } }),
      storage: () => new MemoryStorage(),
    });
  for (let attempt = 0; attempt < 60; attempt++) assert.equal((await upload()).status, 415);

  assert.equal((await upload()).status, 429);
});

test('tipo no permitido (SVG o texto disfrazado de .jpg) → 415', async () => {
  const storage = new MemoryStorage();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal((await handleProductImageUpload(await uploadRequest(svg, 'x.svg', 'image/svg+xml'), { getActor: admin, storage: () => storage })).status, 415);
  assert.equal((await handleProductImageUpload(await uploadRequest(svg, 'foto.jpg', 'image/jpeg'), { getActor: admin, storage: () => storage })).status, 415);
  // Magic bytes válidos pero contenido corrupto
  const fakeJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);
  assert.equal((await handleProductImageUpload(await uploadRequest(fakeJpeg), { getActor: admin, storage: () => storage })).status, 422);
  assert.equal(storage.objects.size, 0);
});

test('imagen válida queda en WebP, ≤1600 px, bajo el tamaño objetivo y con prefijo de organización', async () => {
  const storage = new MemoryStorage();
  // Phone-like photo: 3000x2000 JPEG with EXIF metadata, under the 5 MB limit.
  const input = await sharp(await noisyPng(3000, 2000)).jpeg({ quality: 90 }).withMetadata({ exif: { IFD0: { Copyright: 'test' } } }).toBuffer();
  assert.ok(input.length < 5 * 1024 * 1024, `input ${input.length}`);
  const result = await handleProductImageUpload(await uploadRequest(input), { getActor: admin, storage: () => storage });
  assert.equal(result.status, 201);
  assert.match(result.body.url ?? '', new RegExp(`^/api/images/${ORG_A}/products/[0-9a-f-]{36}\\.webp$`));

  const [key, stored] = [...storage.objects.entries()][0];
  assert.ok(key.startsWith(`${ORG_A}/products/`));
  assert.equal(stored.contentType, 'image/webp');
  assert.equal(detectImageType(stored.data), 'webp');
  assert.ok(stored.data.length <= TARGET_OUTPUT_BYTES, `size ${stored.data.length}`);
  const meta = await sharp(stored.data).metadata();
  assert.equal(meta.format, 'webp');
  assert.ok((meta.width ?? 0) <= MAX_IMAGE_DIMENSION && (meta.width ?? 0) >= 800);
  assert.ok((meta.height ?? 0) <= MAX_IMAGE_DIMENSION);
  assert.equal(meta.exif, undefined, 'sin metadatos');
});

test('ruido extremo también termina bajo el tamaño objetivo (reduce calidad y dimensión)', async () => {
  const storage = new MemoryStorage();
  const input = await noisyPng(2000, 1500, 127);
  const result = await handleProductImageUpload(await uploadRequest(input, 'ruido.png', 'image/png'), { getActor: admin, storage: () => storage, maxBytes: 20 * 1024 * 1024 });
  assert.equal(result.status, 201);
  const stored = [...storage.objects.values()][0];
  assert.ok(stored.data.length <= TARGET_OUTPUT_BYTES, `size ${stored.data.length}`);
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
    await storage.delete(key); // idempotente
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
  // Sin las variables del bucket sigue como antes, en el volumen (con un aviso en producción).
  assert.ok(createStorageFromEnv({ NODE_ENV: 'production', UPLOADS_DIR: '/app/uploads' }) instanceof DiskImageStorage);
  assert.throws(() => createStorageFromEnv({ NODE_ENV: 'production' }), /S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY \(or UPLOADS_DIR\)/);
  // Algunas variables del bucket pero no todas: un error que las nombra.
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
