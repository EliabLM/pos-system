import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ApiClientError, createApiClient, unwrap } from '@pos/api-client';
import { MemoryImageStorage } from '@pos/core/images';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const API_URL = 'https://api.example.test';
const PATH = '/api/v1/products';
const ONE = '/api/v1/products/{id}';

describe('escrituras de productos en /api/v1', () => {
  const storage = new MemoryImageStorage();
  const app = createApp({ apiUrl: API_URL, imageStorage: storage });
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

  const create = async (email: string | null, body: Record<string, unknown>) => {
    const req = request(app).post(PATH);
    if (email) req.set('cookie', await as(email));
    const res = await req.send(body);
    assertMatchesContract(contract, res, 'post', PATH);
    return res;
  };

  const body = (fields: Record<string, unknown> = {}) => ({
    name: `Producto ${randomUUID().slice(0, 8)}`,
    costPrice: 1000,
    salePrice: 2500,
    ...fields,
  });

  const keyOf = (tenant: Tenant) => `${tenant.organization.id}/products/${randomUUID()}.webp`;

  const storedImage = async (tenant: Tenant) => {
    const key = keyOf(tenant);
    await storage.put(key, Buffer.from('webp'), 'image/webp');
    return key;
  };

  const update = async (email: string | null, id: string, body: Record<string, unknown>) => {
    const req = request(app).patch(`${PATH}/${id}`);
    if (email) req.set('cookie', await as(email));
    const res = await req.send(body);
    assertMatchesContract(contract, res, 'patch', ONE);
    return res;
  };

  const existing = async (tenant: Tenant, fields: Record<string, unknown> = {}) => {
    const res = await create(tenant.owner.email, body(fields));
    expect(res.status).toBe(201);
    return res.body as { id: string; name: string; imageUrl: string | null };
  };

  const priceChanges = (productId: string) =>
    fixtures.db.auditLog.findMany({
      where: { targetId: productId, metadata: { path: ['event'], equals: 'product.updated' } },
      orderBy: { sequence: 'asc' },
    });

  const countNamed = (name: string) => fixtures.db.product.count({ where: { name } });

  const referenceOf = (tenant: Tenant, field: string) => {
    const organizationId = tenant.organization.id;
    const suffix = randomUUID().slice(0, 8);
    const name = `Ajena ${suffix}`;
    if (field === 'categoryId') return fixtures.db.category.create({ data: { organizationId, name } });
    if (field === 'brandId') return fixtures.db.brand.create({ data: { organizationId, name } });
    return fixtures.db.unitMeasure.create({ data: { organizationId, name, abbreviation: suffix } });
  };

  const FOREIGN_REFERENCES = [
    ['categoryId', 'La categoría especificada no existe'],
    ['brandId', 'La marca especificada no existe'],
    ['unitMeasureId', 'La unidad de medida especificada no existe'],
  ];

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('escribe-alfa');
    beta = await fixtures.createTenant('escribe-beta');
  });
  afterAll(async () => {
    await fixtures.db.auditLog.deleteMany({
      where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } },
    });
    await fixtures.cleanUp();
  });

  describe('crear', () => {
    it('el propietario crea un producto y lo recibe con su detalle', async () => {
      const organizationId = alpha.organization.id;
      const category = await fixtures.db.category.create({ data: { organizationId, name: 'Granos' } });
      const brand = await fixtures.db.brand.create({ data: { organizationId, name: 'Diana' } });
      const unit = await fixtures.db.unitMeasure.create({
        data: { organizationId, name: 'Kilogramo', abbreviation: 'kg' },
      });

      const res = await create(alpha.owner.email, {
        name: '  Arroz 1 kg ',
        description: 'Grano largo',
        sku: 'ARZ-1000',
        barcode: '7701234000024',
        costPrice: 3000,
        salePrice: 4200.5,
        minStock: 5,
        currentStock: 12,
        categoryId: category.id,
        brandId: brand.id,
        unitMeasureId: unit.id,
      });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Arroz 1 kg',
        description: 'Grano largo',
        sku: 'ARZ-1000',
        barcode: '7701234000024',
        salePrice: 4200.5,
        costPrice: 3000,
        lossPerUnit: null,
        minStock: 5,
        currentStock: 12,
        isActive: true,
        imageUrl: null,
        alcoholGrade: null,
        volume: null,
        size: null,
        color: null,
        model: null,
        category: { id: category.id, name: 'Granos' },
        brand: { id: brand.id, name: 'Diana' },
        unitMeasure: { id: unit.id, name: 'Kilogramo', abbreviation: 'kg' },
        categoryId: category.id,
        brandId: brand.id,
        unitMeasureId: unit.id,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      const read = await request(app)
        .get(`${PATH}/${res.body.id}`)
        .set('cookie', await as(alpha.owner.email));
      expect(read.body).toEqual(res.body);
    });

    it('el detalle trae los atributos del giro, también para el administrador', async () => {
      const attributes = { alcoholGrade: 37.5, volume: 750, size: '38', color: 'Negro', model: 'Clásico' };

      const res = await create(alpha.owner.email, body(attributes));

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject(attributes);
      const forAdmin = await request(app)
        .get(`${PATH}/${res.body.id}`)
        .set('cookie', await as(alpha.admin.email));
      expect(forAdmin.body).toMatchObject(attributes);
    });

    it('asocia la imagen subida por su clave y la API la sirve con su URL', async () => {
      const imageKey = await storedImage(alpha);

      const res = await create(alpha.owner.email, body({ imageKey }));

      expect(res.status).toBe(201);
      expect(res.body.imageUrl).toBe(`${API_URL}/api/v1/images/${imageKey}`);
    });

    it('rechaza la imagen de otra organización y no crea nada', async () => {
      const input = body({ imageKey: await storedImage(beta) });

      const res = await create(alpha.owner.email, input);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('La imagen no es válida: sube una imagen de tu organización');
      expect(await countNamed(input.name)).toBe(0);
    });

    it('rechaza una clave de la organización que no está en el almacenamiento y no crea nada', async () => {
      const input = body({ imageKey: keyOf(alpha) });

      const res = await create(alpha.owner.email, input);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('La imagen no existe: súbela de nuevo');
      expect(await countNamed(input.name)).toBe(0);
    });

    it.each(['https://otra.example/foto.webp', '../products/x.webp'])('rechaza la clave %s', async (imageKey) => {
      expect((await create(alpha.owner.email, body({ imageKey }))).status).toBe(422);
    });

    it.each([
      ['sku', 'Ya existe un producto con ese SKU en la organización'],
      ['barcode', 'Ya existe un producto con ese código de barras en la organización'],
    ])('no repite el %s dentro de la organización', async (field, message) => {
      const value = `REP-${randomUUID().slice(0, 8)}`;
      expect((await create(alpha.owner.email, body({ [field]: value }))).status).toBe(201);

      const repeated = await create(alpha.owner.email, body({ [field]: ` ${value} ` }));

      expect(repeated.status).toBe(409);
      expect(repeated.body.detail).toBe(message);
      expect((await create(beta.owner.email, body({ [field]: value }))).status).toBe(201);
    });

    it('dos altas a la vez con el mismo SKU: una se crea y la otra recibe el 409', async () => {
      await as(alpha.owner.email);
      for (let round = 0; round < 5; round++) {
        const sku = `CARRERA-${round}-${randomUUID().slice(0, 8)}`;

        const results = await Promise.all([1, 2].map(() => create(alpha.owner.email, body({ sku }))));

        expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      }
    });

    it('un SKU o código de barras vacío es no tenerlo: no chocan entre sí', async () => {
      for (let round = 0; round < 2; round++) {
        const res = await create(alpha.owner.email, body({ sku: '', barcode: '  ' }));

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ sku: null, barcode: null });
      }
    });

    it.each(FOREIGN_REFERENCES)('rechaza un %s de otra organización y no crea nada', async (field = '', message = '') => {
      const input = body({ [field]: (await referenceOf(beta, field)).id });

      const res = await create(alpha.owner.email, input);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      expect(await countNamed(input.name)).toBe(0);
    });

    it('el administrador recibe 403 y sin sesión 401; no se crea nada', async () => {
      const input = body();

      expect((await create(alpha.admin.email, input)).status).toBe(403);
      expect((await create(null, input)).status).toBe(401);
      expect(await countNamed(input.name)).toBe(0);
    });

    it('422 con los campos que faltan o no valen, y con un campo que no existe', async () => {
      const missing = await create(alpha.owner.email, { name: ' ', salePrice: -1 });
      expect(missing.status).toBe(422);
      expect((missing.body.errors as { field: string }[]).map((error) => error.field).sort()).toEqual([
        'costPrice',
        'name',
        'salePrice',
      ]);

      expect((await create(alpha.owner.email, body({ organizationId: beta.organization.id }))).status).toBe(422);
    });
  });

  describe('editar', () => {
    it('cambia solo lo que se envía', async () => {
      const product = await existing(alpha, { sku: `ED-${randomUUID().slice(0, 8)}`, minStock: 2, currentStock: 7 });

      const res = await update(alpha.owner.email, product.id, { name: 'Nombre corregido', description: 'Nueva' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: product.id,
        name: 'Nombre corregido',
        description: 'Nueva',
        salePrice: 2500,
        costPrice: 1000,
        minStock: 2,
        currentStock: 7,
        isActive: true,
      });
    });

    it('un producto sin categoría, marca ni unidad se crea y se le edita el precio', async () => {
      const created = await create(alpha.owner.email, body({ categoryId: null, brandId: null, unitMeasureId: null }));
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ category: null, brand: null, unitMeasure: null });

      const res = await update(alpha.owner.email, created.body.id, { salePrice: 3100 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ salePrice: 3100, category: null, brand: null, unitMeasure: null });
      const stored = await fixtures.db.product.findUniqueOrThrow({ where: { id: created.body.id } });
      expect([stored.categoryId, stored.brandId, stored.unitMeasureId]).toEqual([null, null, null]);
    });

    it('cada cambio de precio queda en la auditoría, con el anterior y el nuevo', async () => {
      const product = await existing(alpha);

      expect((await update(alpha.owner.email, product.id, { salePrice: 3000 })).status).toBe(200);
      expect((await update(alpha.owner.email, product.id, { costPrice: 1200.5 })).status).toBe(200);

      expect(await priceChanges(product.id)).toEqual([
        expect.objectContaining({
          organizationId: alpha.organization.id,
          actorUserId: alpha.owner.id,
          action: 'UPDATE',
          targetType: 'product',
          metadata: { event: 'product.updated', channel: 'APP' },
          theme: 'CATALOG',
          oldValues: { salePrice: 2500 },
          newValues: { salePrice: 3000 },
        }),
        expect.objectContaining({
          oldValues: { costPrice: 1000 },
          newValues: { costPrice: 1200.5 },
        }),
      ]);
    });

    it('con el mismo precio solo queda lo que sí cambió, y sin cambios no audita nada', async () => {
      const product = await existing(alpha);

      await update(alpha.owner.email, product.id, { name: 'Otro nombre', salePrice: 2500, costPrice: 1000 });
      await update(alpha.owner.email, product.id, { name: 'Otro nombre', salePrice: 2500, costPrice: 1000 });

      expect((await priceChanges(product.id)).map((row) => row.newValues)).toEqual([{ name: 'Otro nombre' }]);
    });

    it('no toma el SKU ni el código de barras de otro producto; los propios sí se pueden reenviar', async () => {
      const sku = `ED-${randomUUID().slice(0, 8)}`;
      const barcode = `ED-${randomUUID().slice(0, 8)}`;
      await existing(alpha, { sku, barcode });
      const own = `ED-${randomUUID().slice(0, 8)}`;
      const product = await existing(alpha, { sku: own });

      const takenSku = await update(alpha.owner.email, product.id, { sku, salePrice: 9999 });
      expect(takenSku.status).toBe(409);
      expect(takenSku.body.detail).toBe('Ya existe un producto con ese SKU en la organización');
      expect((await update(alpha.owner.email, product.id, { barcode })).status).toBe(409);
      expect(await priceChanges(product.id)).toEqual([]);

      expect((await update(alpha.owner.email, product.id, { sku: own })).status).toBe(200);
    });

    it('rechaza la imagen de otra organización', async () => {
      const product = await existing(alpha);

      expect((await update(alpha.owner.email, product.id, { imageKey: await storedImage(beta) })).status).toBe(422);
    });

    it.each(FOREIGN_REFERENCES)('rechaza un %s de otra organización y no lo guarda', async (field = '', message = '') => {
      const product = await existing(alpha);

      const res = await update(alpha.owner.email, product.id, { [field]: (await referenceOf(beta, field)).id });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      const saved = await fixtures.db.product.findFirstOrThrow({ where: { id: product.id } });
      expect(saved).toMatchObject({ categoryId: null, brandId: null, unitMeasureId: null });
    });

    it('rechaza una imagen que no está en el almacenamiento y conserva la que tenía', async () => {
      const imageKey = await storedImage(alpha);
      const product = await existing(alpha, { imageKey });

      const res = await update(alpha.owner.email, product.id, { imageKey: keyOf(alpha) });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('La imagen no existe: súbela de nuevo');
      expect(await storage.exists(imageKey)).toBe(true);
    });

    it('al cambiar o quitar la imagen borra la anterior del almacenamiento si nadie más la usa', async () => {
      const first = await storedImage(alpha);
      const second = await storedImage(alpha);
      const product = await existing(alpha, { imageKey: first });
      const twin = await existing(alpha, { imageKey: first });

      const changed = await update(alpha.owner.email, product.id, { imageKey: second });
      expect(changed.body.imageUrl).toBe(`${API_URL}/api/v1/images/${second}`);
      expect(await storage.exists(first)).toBe(true);

      await update(alpha.owner.email, twin.id, { imageKey: null });
      expect(await storage.exists(first)).toBe(false);

      await update(alpha.owner.email, product.id, { name: 'La imagen no se toca' });
      expect(await storage.exists(second)).toBe(true);
    });

    it('desactiva y reactiva', async () => {
      const product = await existing(alpha);

      const off = await update(alpha.owner.email, product.id, { isActive: false });
      expect(off.body.isActive).toBe(false);
      const forAdmin = await request(app)
        .get(`${PATH}/${product.id}`)
        .set('cookie', await as(alpha.admin.email));
      expect(forAdmin.status).toBe(404);

      const on = await update(alpha.owner.email, product.id, { isActive: true });
      expect(on.body.isActive).toBe(true);
    });

    it('el administrador recibe 403 y sin sesión 401; nada cambia', async () => {
      const product = await existing(alpha);

      expect((await update(alpha.admin.email, product.id, { salePrice: 1 })).status).toBe(403);
      expect((await update(null, product.id, { salePrice: 1 })).status).toBe(401);
      expect(await priceChanges(product.id)).toEqual([]);
    });

    it('404 con un producto de otra organización, borrado o inexistente', async () => {
      const foreign = await existing(beta);
      const deleted = await existing(alpha);
      await fixtures.db.product.update({
        where: { id: deleted.id },
        data: { isDeleted: true, deletedAt: new Date() },
      });

      for (const id of [foreign.id, deleted.id, randomUUID()]) {
        const res = await update(alpha.owner.email, id, { name: 'Ajeno' });
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Producto no encontrado');
      }
      expect(await countNamed('Ajeno')).toBe(0);
    });

    it('422 sin nada que cambiar o al intentar cambiar el stock', async () => {
      const product = await existing(alpha);

      expect((await update(alpha.owner.email, product.id, {})).status).toBe(422);
      expect((await update(alpha.owner.email, product.id, { currentStock: 99 })).status).toBe(422);
    });
  });

  describe('eliminar', () => {
    const remove = async (email: string | null, id: string) => {
      const req = request(app).delete(`${PATH}/${id}`);
      if (email) req.set('cookie', await as(email));
      const res = await req.send();
      assertMatchesContract(contract, res, 'delete', ONE);
      return res;
    };

    const deletions = (productId: string) =>
      fixtures.db.auditLog.findMany({
        where: { targetId: productId, metadata: { path: ['event'], equals: 'product.deleted' } },
      });

    it('elimina un producto sin compras ni ventas y lo deja en la Bitácora', async () => {
      const product = await existing(alpha);

      expect((await remove(alpha.owner.email, product.id)).status).toBe(204);

      const after = await request(app)
        .get(`${PATH}/${product.id}`)
        .set('cookie', await as(alpha.owner.email));
      expect(after.status).toBe(404);
      expect(await deletions(product.id)).toMatchObject([{ metadata: { event: 'product.deleted', channel: 'APP' } }]);
    });

    it('409 con el motivo de la web si tiene compras, y el producto sigue', async () => {
      const product = await existing(alpha);
      await fixtures.db.purchase.create({
        data: {
          organizationId: alpha.organization.id,
          supplierId: (
            await fixtures.db.supplier.create({
              data: { organizationId: alpha.organization.id, name: `Proveedor ${randomUUID().slice(0, 8)}` },
            })
          ).id,
          purchaseNumber: `C-${randomUUID().slice(0, 8)}`,
          total: 1000,
          status: 'PENDING',
          purchaseDate: new Date(),
          purchaseItems: {
            create: { productId: product.id, quantity: 1, unitPrice: 1000, subtotal: 1000 },
          },
        },
      });

      const res = await remove(alpha.owner.email, product.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(
        'No se puede eliminar el producto porque tiene 1 compra o venta asociada. Puedes desactivarlo para que deje de aparecer en las ventas.',
      );
      expect(await deletions(product.id)).toEqual([]);
      expect(await fixtures.db.product.count({ where: { id: product.id, isDeleted: false } })).toBe(1);
    });

    it('el administrador recibe 403 y sin sesión 401; 404 si es de otra organización o no existe', async () => {
      const product = await existing(alpha);
      const foreign = await existing(beta);

      expect((await remove(alpha.admin.email, product.id)).status).toBe(403);
      expect((await remove(null, product.id)).status).toBe(401);
      for (const id of [foreign.id, randomUUID()]) {
        const res = await remove(alpha.owner.email, id);
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Producto no encontrado');
      }
      expect(await fixtures.db.product.count({ where: { id: { in: [product.id, foreign.id] }, isDeleted: false } })).toBe(2);
    });
  });

  it('@pos/api-client crea, edita y desactiva, y entrega el rechazo como ApiClientError', async () => {
    const server = await listen(app);
    try {
      const cookie = await as(alpha.owner.email);
      const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });
      const sku = `CLI-${randomUUID().slice(0, 8)}`;

      const created = await unwrap(
        api.POST('/api/v1/products', { body: { name: 'Del cliente', sku, salePrice: 2500, costPrice: 1000 } }),
      );
      const off = await unwrap(
        api.PATCH('/api/v1/products/{id}', { params: { path: { id: created.id } }, body: { isActive: false } }),
      );
      const repeated = await unwrap(
        api.POST('/api/v1/products', { body: { name: 'Repetido', sku, salePrice: 1, costPrice: 1 } }),
      ).catch((reason: unknown) => reason);

      expect(off).toMatchObject({ id: created.id, isActive: false });
      expect(repeated).toBeInstanceOf(ApiClientError);
      expect(repeated).toMatchObject({ status: 409, message: 'Ya existe un producto con ese SKU en la organización' });
    } finally {
      await server.close();
    }
  });
});
