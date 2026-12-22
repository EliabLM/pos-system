import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { ApiClientError, createApiClient, discardImage, uploadImage } from '@pos/api-client';
import { MemoryImageStorage } from '@pos/core/images';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const API_URL = 'https://api.example.test';
const WEB_URL = 'https://pos.example.test';
const UPLOAD = '/api/v1/images';
const IMAGE = '/api/v1/images/{key}';
const MAX_BYTES = 256 * 1024;

const png = (width = 64, height = 48) =>
  sharp({ create: { width, height, channels: 3, background: '#c33' } }).png().toBuffer();

async function noisyPng(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let index = 0; index < raw.length; index++) raw[index] = (index * 2654435761) >>> 24;
  return sharp(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
}

describe('imágenes de producto en la API', () => {
  const storage = new MemoryImageStorage();
  const app = createApp({ apiUrl: API_URL, webUrl: WEB_URL, imageStorage: storage, maxImageUploadBytes: MAX_BYTES });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (email: string) => {
    const cached = cookies.get(email);
    if (cached) return cached;
    const cookie = await signIn(app, email);
    cookies.set(email, cookie);
    return cookie;
  };

  const upload = async (email: string | null, file: Buffer, name = 'foto.png') => {
    const req = request(app).post(UPLOAD);
    if (email) req.set('cookie', await as(email));
    const res = await req.attach('file', file, name);
    assertMatchesContract(contract, res, 'post', UPLOAD);
    return res;
  };

  const discard = async (email: string | null, key: string) => {
    const req = request(app).delete(`/api/v1/images/${key}`);
    if (email) req.set('cookie', await as(email));
    const res = await req;
    assertMatchesContract(contract, res, 'delete', IMAGE);
    return res;
  };

  const read = async (path: string, headers: Record<string, string> = {}) => {
    const res = await request(app).get(path).set(headers).buffer(true).parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        const bytes = Buffer.concat(chunks);
        done(null, String(stream.headers['content-type']).includes('json') ? JSON.parse(bytes.toString()) : bytes);
      });
    });
    assertMatchesContract(contract, res, 'get', IMAGE);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('img-alfa');
    beta = await fixtures.createTenant('img-beta');
  });
  afterAll(() => fixtures.cleanUp());

  it('el propietario sube una imagen: queda en WebP bajo su organización y la API la sirve', async () => {
    const res = await upload(alpha.owner.email, await png(2400, 1200));

    expect(res.status).toBe(201);
    const { key, url } = res.body as { key: string; url: string };
    expect(key).toMatch(new RegExp(`^${alpha.organization.id}/products/[0-9a-f-]{36}\\.webp$`));
    expect(url).toBe(`${API_URL}/api/v1/images/${key}`);
    expect(await storage.exists(key)).toBe(true);

    const image = await read(new URL(url).pathname);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/webp');
    expect(image.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    expect(image.headers['cross-origin-resource-policy']).toBe('cross-origin');
    const meta = await sharp(image.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 1600, height: 800 });
  });

  it('con el ETag de la imagen responde 304 sin cuerpo', async () => {
    const { key } = (await upload(alpha.owner.email, await png())).body as { key: string };
    const first = await read(`/api/v1/images/${key}`);

    const again = await read(`/api/v1/images/${key}`, { 'if-none-match': String(first.headers.etag) });

    expect(again.status).toBe(304);
  });

  it('un administrador no puede subir imágenes', async () => {
    const res = await upload(alpha.admin.email, await png());

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
  });

  it('sin sesión responde 401', async () => {
    const res = await upload(null, await png());

    expect(res.status).toBe(401);
  });

  it('un archivo que no es imagen responde 415, aunque diga ser PNG', async () => {
    const res = await upload(alpha.owner.email, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'foto.png');

    expect(res.status).toBe(415);
    expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:unsupported-media-type', detail: 'Formato no permitido. Usa JPG, PNG o WebP' });
  });

  it('una imagen de 24 megapíxeles se procesa; una de más responde 422', async () => {
    const solid = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#c33' } }).webp().toBuffer();

    const atLimit = await upload(alpha.owner.email, await solid(6000, 4000), 'foto.webp');
    const over = await upload(alpha.owner.email, await solid(6001, 4000), 'foto.webp');

    expect(atLimit.status).toBe(201);
    expect(over.status).toBe(422);
    expect(over.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(over.body).toMatchObject({
      type: 'urn:pos-agil:problem:validation',
      detail: 'La imagen supera el máximo de 24 megapíxeles',
    });
  }, 30_000);

  it('respeta la orientación de la cámara y la transparencia', async () => {
    const turned = await sharp({ create: { width: 80, height: 40, channels: 3, background: '#c33' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const clear = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .png()
      .toBuffer();
    const stored = async (file: Buffer) => {
      const { key } = (await upload(alpha.owner.email, file)).body as { key: string };
      return sharp((await storage.get(key))?.data).metadata();
    };

    expect(await stored(turned)).toMatchObject({ width: 40, height: 80 });
    expect(await stored(clear)).toMatchObject({ hasAlpha: true });
  });

  it('un archivo sobre el límite responde 413', async () => {
    const big = await noisyPng(400, 400);
    expect(big.length).toBeGreaterThan(MAX_BYTES);

    const res = await upload(alpha.owner.email, big);

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:payload-too-large' });
  });

  it('sin el campo file responde 400', async () => {
    const res = await request(app)
      .post(UPLOAD)
      .set('cookie', await as(alpha.owner.email))
      .field('otro', 'x');
    assertMatchesContract(contract, res, 'post', UPLOAD);

    expect(res.status).toBe(400);
  });

  it('cada organización sube bajo su propia clave', async () => {
    const { key } = (await upload(beta.owner.email, await png())).body as { key: string };

    expect(key.startsWith(`${beta.organization.id}/products/`)).toBe(true);
  });

  it('una clave que no existe responde 404', async () => {
    const res = await read(`/api/v1/images/${alpha.organization.id}/products/00000000-0000-4000-8000-000000000000.webp`);

    expect(res.status).toBe(404);
  });

  it('no sale de las claves válidas: rutas relativas, otras extensiones u otras carpetas responden 404', async () => {
    const [key] = [...storage.keys()];
    for (const path of [
      '/api/v1/images/..%2F..%2Fetc%2Fpasswd',
      `/api/v1/images/${alpha.organization.id}/products/..%2F..%2Fsecreto.webp`,
      '/api/v1/images/secreto.webp',
      `/api/v1/images/${key?.replace('.webp', '.png')}`,
      `/api/v1/images/${alpha.organization.id}/otra/${key?.split('/')[2]}`,
    ]) {
      const res = await read(path);
      expect(res.status, path).toBe(404);
    }
  });

  it('las imágenes son públicas: no piden sesión y no dependen de la organización', async () => {
    const { key } = (await upload(beta.owner.email, await png())).body as { key: string };

    const res = await read(`/api/v1/images/${key}`, { cookie: await as(alpha.owner.email) });

    expect(res.status).toBe(200);
  });

  it('@pos/api-client sube la imagen con la sesión y entrega su clave y URL', async () => {
    const server = await listen(app);
    try {
      const cookie = await as(alpha.owner.email);
      const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

      const uploaded = await uploadImage(api, new Blob([new Uint8Array(await png())], { type: 'image/png' }), 'foto.png');

      expect(uploaded.url).toBe(`${API_URL}/api/v1/images/${uploaded.key}`);
      expect(await storage.exists(uploaded.key)).toBe(true);

      const denied = await uploadImage(
        createApiClient({ baseUrl: server.url, getCookie: async () => as(alpha.admin.email) }),
        new Blob([new Uint8Array(await png())], { type: 'image/png' }),
      ).catch((reason: unknown) => reason);
      expect(denied).toBeInstanceOf(ApiClientError);
      expect(denied).toMatchObject({ status: 403 });

      await discardImage(api, uploaded.key);
      expect(await storage.exists(uploaded.key)).toBe(false);
    } finally {
      await server.close();
    }
  });

  it('el propietario descarta una imagen recién subida y deja de existir', async () => {
    const { key } = (await upload(alpha.owner.email, await png())).body as { key: string };

    const res = await discard(alpha.owner.email, key);

    expect(res.status).toBe(204);
    expect(await storage.exists(key)).toBe(false);
    expect((await read(`/api/v1/images/${key}`)).status).toBe(404);
  });

  it('no descarta una imagen que ya usa un producto', async () => {
    const { key } = (await upload(alpha.owner.email, await png())).body as { key: string };
    await fixtures.db.product.create({
      data: { organizationId: alpha.organization.id, name: 'Foto en uso', costPrice: 1, salePrice: 2, image: `/api/images/${key}` },
    });

    const res = await discard(alpha.owner.email, key);

    expect(res.status).toBe(204);
    expect(await storage.exists(key)).toBe(true);
  });

  it('un administrador no descarta imágenes y sin sesión responde 401', async () => {
    const { key } = (await upload(alpha.owner.email, await png())).body as { key: string };

    expect((await discard(alpha.admin.email, key)).status).toBe(403);
    expect((await discard(null, key)).status).toBe(401);
    expect(await storage.exists(key)).toBe(true);
  });

  it('no descarta la imagen de otra organización ni una clave inválida', async () => {
    const { key } = (await upload(beta.owner.email, await png())).body as { key: string };

    expect((await discard(alpha.owner.email, key)).status).toBe(404);
    expect((await discard(alpha.owner.email, `${alpha.organization.id}/products/..%2Fx.webp`)).status).toBe(404);
    expect(await storage.exists(key)).toBe(true);
  });

  it('los productos traen la URL de su imagen servida por la API', async () => {
    const { key } = (await upload(alpha.owner.email, await png())).body as { key: string };
    await fixtures.db.product.create({
      data: { organizationId: alpha.organization.id, name: 'Con foto', costPrice: 1, salePrice: 2, image: `/api/images/${key}` },
    });

    const res = await request(app)
      .get('/api/v1/products')
      .query({ search: 'Con foto' })
      .set('cookie', await as(alpha.owner.email));

    expect(res.body.data).toEqual([expect.objectContaining({ imageUrl: `${API_URL}/api/v1/images/${key}` })]);
  });
});

describe('límite de subidas por organización', () => {
  const storage = new MemoryImageStorage();
  const app = createApp({ apiUrl: API_URL, webUrl: WEB_URL, imageStorage: storage, imageUploadsPerHour: 2 });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('img-cupo-alfa');
    beta = await fixtures.createTenant('img-cupo-beta');
  });
  afterAll(() => fixtures.cleanUp());

  const upload = async (cookie: string) => {
    const res = await request(app).post(UPLOAD).set('cookie', cookie).attach('file', await png(), 'foto.png');
    assertMatchesContract(contract, res, 'post', UPLOAD);
    return res;
  };

  it('pasado el límite responde 429 y no guarda nada; las otras organizaciones siguen subiendo', async () => {
    const owner = await signIn(app, alpha.owner.email);
    expect((await upload(owner)).status).toBe(201);
    expect((await upload(owner)).status).toBe(201);

    const over = await upload(owner);

    expect(over.status).toBe(429);
    expect(over.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(over.body).toMatchObject({
      type: 'urn:pos-agil:problem:rate-limited',
      status: 429,
      detail: 'Se alcanzó el límite de 2 imágenes por hora. Espera antes de subir otra',
    });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(3500);
    expect([...storage.keys()]).toHaveLength(2);
    expect((await upload(await signIn(app, beta.owner.email))).status).toBe(201);
  });
});

describe('imágenes sin almacenamiento configurado', () => {
  const app = createApp({ apiUrl: API_URL, webUrl: WEB_URL, imageStorage: null });
  const fixtures = createTenantFixtures(app);
  let tenant: Tenant;
  let contract: OpenApiDocument;

  beforeAll(async () => {
    contract = await readContract(app);
    tenant = await fixtures.createTenant('img-sin');
  });
  afterAll(() => fixtures.cleanUp());

  it('subir responde 503 y no rompe nada más', async () => {
    const res = await request(app)
      .post(UPLOAD)
      .set('cookie', await signIn(app, tenant.owner.email))
      .attach('file', await png(), 'foto.png');
    assertMatchesContract(contract, res, 'post', UPLOAD);

    expect(res.status).toBe(503);
  });

  it('los productos siguen apuntando sus imágenes a la web, como antes', async () => {
    const key = `${tenant.organization.id}/products/11111111-1111-4111-8111-111111111111.webp`;
    await fixtures.db.product.create({
      data: { organizationId: tenant.organization.id, name: 'Vieja', costPrice: 1, salePrice: 2, image: `/api/images/${key}` },
    });

    const res = await request(app).get('/api/v1/products').set('cookie', await signIn(app, tenant.owner.email));

    expect(res.body.data).toEqual([expect.objectContaining({ imageUrl: `${WEB_URL}/api/images/${key}` })]);
  });
});
