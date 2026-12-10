import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApiClient, unwrap, uploadImage } from '@pos/api-client';
import { MemoryImageStorage } from '@pos/core/images';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const API_URL = 'https://api.example.test';

/**
 * The E2E of spec #340: what the owner does in the app (#351), with the same
 * client and the same calls, over real HTTP against the real API and database.
 * Only the bucket is in memory. The screens are tested in pos-system-app.
 */
describe('E2E: el propietario cambia el precio y la foto de un producto desde la app', () => {
  const app = createApp({ apiUrl: API_URL, imageStorage: new MemoryImageStorage() });
  const fixtures = createTenantFixtures(app);
  let server: Awaited<ReturnType<typeof listen>>;
  let tenant: Tenant;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('app-edita');
    server = await listen(app);
  });
  afterAll(async () => {
    await server.close();
    await fixtures.db.auditLog.deleteMany({ where: { organizationId: tenant.organization.id } });
    await fixtures.cleanUp();
  });

  it('el precio y la foto nuevos se ven en el detalle y en la lista de la API', async () => {
    const cookie = await signIn(app, tenant.owner.email);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });
    const { id } = await unwrap(
      api.POST('/api/v1/products', { body: { name: 'Arroz de la app', costPrice: 1800, salePrice: 2400 } }),
    );
    const detail = () => unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id } } }));
    const listed = async () => {
      const page = await unwrap(api.GET('/api/v1/products', { params: { query: { search: 'Arroz de la app' } } }));
      return page.data.find((item) => item.id === id);
    };

    // «Editar» → «Guardar».
    await unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body: { salePrice: 3100 } }));

    expect(await detail()).toMatchObject({ salePrice: 3100, imageUrl: null });
    expect(await listed()).toMatchObject({ salePrice: 3100 });

    // «Cambiar foto»: first the upload, then the product points to it.
    const photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c33' } })
      .jpeg()
      .toBuffer();
    const { key, url } = await uploadImage(api, new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'foto.jpg');
    expect((await detail()).imageUrl).toBeNull();

    await unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body: { imageKey: key } }));

    expect(await detail()).toMatchObject({ salePrice: 3100, imageUrl: url });
    expect(await listed()).toMatchObject({ imageUrl: url });
    // The address the app loads the photo from, without a session.
    const image = await request(app).get(new URL(url).pathname);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/webp');
  });
});
