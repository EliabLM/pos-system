import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PURCHASES = '/api/v1/purchases';
const PURCHASE = '/api/v1/purchases/{id}';
const RECEIVE = '/api/v1/purchases/{id}/receive';
const CANCEL = '/api/v1/purchases/{id}/cancel';

interface Stock {
  supplierId: string;
  rice: string;
  oil: string;
}

describe('compras por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let alphaStock: Stock;
  let betaStock: Stock;

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { id = '', body, key = randomUUID(), query }: { id?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const order = (stock: Stock, extra: object = {}) => ({
    supplierId: stock.supplierId,
    items: [
      { productId: stock.rice, quantity: 3, unitCost: 1_500.5 },
      { productId: stock.oil, quantity: 2, unitCost: 8_000 },
    ],
    ...extra,
  });
  const create = (body: object, cookie = owner, key?: string) =>
    send('post', PURCHASES, cookie, key ? { body, key } : { body });
  const receive = (id: string, cookie = owner, key?: string) =>
    send('post', RECEIVE, cookie, key ? { id, key } : { id });
  const cancel = (id: string, reason: string, cookie = owner) =>
    send('post', CANCEL, cookie, { id, body: { reason }, key: null });

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;
  const costOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { costPrice: true } })).costPrice.toNumber();

  const stockFor = async (tenant: Tenant): Promise<Stock> => {
    const organizationId = tenant.organization.id;
    const product = async (name: string) =>
      (await db.product.create({ data: { organizationId, name, costPrice: 1_000, salePrice: 2_000, currentStock: 10 } })).id;
    return {
      supplierId: (await db.supplier.create({ data: { organizationId, name: 'Distribuidora Andina' } })).id,
      rice: await product('Arroz'),
      oil: await product('Aceite'),
    };
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    alphaStock = await stockFor(alpha);
    betaStock = await stockFor(beta);
  });
  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.purchaseItem.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('POST /purchases', () => {
    it('crea la compra pendiente con su número y el total que calcula el servidor', async () => {
      const res = await create(order(alphaStock, { notes: 'Pedido de la semana' }));

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        id: expect.any(String),
        purchaseNumber: expect.stringMatching(/^COMP-\d{8}-\d{4}$/),
        status: 'PENDING',
        total: 20_501.5,
        notes: 'Pedido de la semana',
        receivedDate: null,
        supplier: { id: alphaStock.supplierId, name: 'Distribuidora Andina' },
      });
      expect(res.body.items).toEqual([
        { id: expect.any(String), productId: alphaStock.rice, productName: 'Arroz', quantity: 3, unitCost: 1_500.5, subtotal: 4_501.5 },
        { id: expect.any(String), productId: alphaStock.oil, productName: 'Aceite', quantity: 2, unitCost: 8_000, subtotal: 16_000 },
      ]);
    });

    it('devuelve los productos en el orden en que se enviaron', async () => {
      for (const productIds of [
        [alphaStock.rice, alphaStock.oil],
        [alphaStock.oil, alphaStock.rice],
      ]) {
        const items = productIds.map((productId) => ({ productId, quantity: 1, unitCost: 1_000 }));

        const res = await create(order(alphaStock, { items }));

        expect(res.status).toBe(201);
        expect(res.body.items.map((item: { productId: string }) => item.productId)).toEqual(productIds);
      }
    });

    it('un campo desconocido, en el cuerpo o en un ítem, responde 422 y no crea la compra', async () => {
      const count = () => db.purchase.count({ where: { organizationId: alpha.organization.id } });
      const before = await count();
      const item = { productId: alphaStock.rice, quantity: 1, unitCost: 1_000 };

      const inBody = await create(order(alphaStock, { total: 1, status: 'RECEIVED' }));
      const inItem = await create(order(alphaStock, { items: [{ ...item, unitPrice: 1 }] }));

      for (const res of [inBody, inItem]) {
        expect(res.status).toBe(422);
        expect(res.body.type).toBe('urn:pos-agil:problem:validation');
      }
      expect(await count()).toBe(before);
    });

    it('crear no cambia el stock', async () => {
      const before = await stockOf(alphaStock.rice);
      expect((await create(order(alphaStock))).status).toBe(201);
      expect(await stockOf(alphaStock.rice)).toBe(before);
    });

    it('dos compras creadas a la vez nunca tienen el mismo número', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => create(order(alphaStock))));

      expect(results.map((res) => res.status)).toEqual(Array(6).fill(201));
      const numbers = results.map((res) => res.body.purchaseNumber as string);
      expect(new Set(numbers).size).toBe(6);
    });

    it('repetir la misma Idempotency-Key no crea otra compra, aunque lleguen a la vez', async () => {
      const key = randomUUID();
      const count = () => db.purchase.count({ where: { organizationId: alpha.organization.id } });
      const before = await count();

      const [first, second] = await Promise.all([create(order(alphaStock), owner, key), create(order(alphaStock), owner, key)]);
      const again = await create(order(alphaStock), owner, key);

      expect([first?.status, second?.status, again.status]).toEqual([201, 201, 201]);
      expect(second?.body).toEqual(first?.body);
      expect(again.body).toEqual(first?.body);
      expect(await count()).toBe(before + 1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const res = await send('post', PURCHASES, owner, { body: order(alphaStock), key: null });
      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });

    it('sin ítems o con una cantidad inválida es 422', async () => {
      for (const items of [[], [{ productId: alphaStock.rice, quantity: 0, unitCost: 1 }]]) {
        const res = await create({ supplierId: alphaStock.supplierId, items });
        expect(res.status).toBe(422);
      }
    });

    it('un total que no cabe en la base es 422 y no crea la compra', async () => {
      const organizationId = alpha.organization.id;
      const before = await db.purchase.count({ where: { organizationId } });
      const line = (quantity: number, unitCost: number) => ({ productId: alphaStock.rice, quantity, unitCost });

      const huge = await create(order(alphaStock, { items: [line(1_000_000, 9_999_999_999.99)] }));
      const added = await create(order(alphaStock, { items: [line(1, 6_000_000_000), line(1, 4_000_000_000)] }));

      for (const res of [huge, added]) {
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe('El total de la compra no puede pasar de 9.999.999.999,99');
      }
      expect(await db.purchase.count({ where: { organizationId } })).toBe(before);
    });

    it('acepta una compra que llega justo al total máximo', async () => {
      const res = await create(
        order(alphaStock, { items: [{ productId: alphaStock.rice, quantity: 1, unitCost: 9_999_999_999.99 }] }),
      );

      expect(res.status).toBe(201);
      expect(res.body.total).toBe(9_999_999_999.99);
    });

    it('el proveedor o el producto de otra organización se rechazan', async () => {
      const foreignSupplier = await create(order(alphaStock, { supplierId: betaStock.supplierId }));
      expect(foreignSupplier.status).toBe(422);
      expect(foreignSupplier.body.detail).toBe('El proveedor especificado no existe');

      const foreignProduct = await create({
        supplierId: alphaStock.supplierId,
        items: [{ productId: betaStock.rice, quantity: 1, unitCost: 1 }],
      });
      expect(foreignProduct.status).toBe(422);
      expect(foreignProduct.body.detail).toBe('Uno o más productos no existen o están inactivos');
    });

    it('el administrador recibe 403', async () => {
      const res = await create(order(alphaStock), admin);
      expect(res.status).toBe(403);
      expect(res.body.type).toBe('urn:pos-agil:problem:forbidden');
    });
  });

  describe('POST /purchases/{id}/receive', () => {
    it('suma el stock de cada producto como una Entrada y recalcula su costo promedio', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const rice = await stockOf(alphaStock.rice);
      const oil = await stockOf(alphaStock.oil);

      const res = await receive(purchase.id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: purchase.id, status: 'RECEIVED', receivedDate: expect.any(String) });
      expect(await stockOf(alphaStock.rice)).toBe(rice + 3);
      expect(await stockOf(alphaStock.oil)).toBe(oil + 2);
      expect([rice, await costOf(alphaStock.rice)]).toEqual([10, 1_115.5]);
      const movements = await db.stockMovement.findMany({
        where: { reference: purchase.id },
        select: { productId: true, type: true, quantity: true, previousStock: true, newStock: true, reason: true, userId: true },
      });
      expect(movements).toEqual(
        expect.arrayContaining([
          {
            productId: alphaStock.rice,
            type: 'IN',
            quantity: 3,
            previousStock: rice,
            newStock: rice + 3,
            reason: `Recepción de compra ${purchase.purchaseNumber}`,
            userId: alpha.owner.id,
          },
        ]),
      );
      expect(movements).toHaveLength(2);
    });

    it('recibir dos veces se rechaza con 409 y no suma otra vez', async () => {
      const { body: purchase } = await create(order(alphaStock));
      expect((await receive(purchase.id)).status).toBe(200);
      const rice = await stockOf(alphaStock.rice);

      const again = await receive(purchase.id);

      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('La compra ya fue recibida');
      expect(await stockOf(alphaStock.rice)).toBe(rice);
    });

    it('dos recepciones a la vez de la misma compra suman una sola vez', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const rice = await stockOf(alphaStock.rice);

      const results = await Promise.all([receive(purchase.id), receive(purchase.id)]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      expect(await stockOf(alphaStock.rice)).toBe(rice + 3);
    });

    it('recibir y cancelar a la vez la misma compra deja pasar solo una', async () => {
      for (let round = 0; round < 5; round++) {
        const created = await create(order(alphaStock));
        const before = await stockOf(alphaStock.rice);

        const [received, cancelled] = await Promise.all([receive(created.body.id), cancel(created.body.id, 'No llegó')]);

        expect([received.status, cancelled.status].sort()).toEqual([200, 409]);
        const after = (await send('get', PURCHASE, owner, { id: created.body.id })).body.status;
        expect(after).toBe(received.status === 200 ? 'RECEIVED' : 'CANCELLED');
        expect(await stockOf(alphaStock.rice)).toBe(before + (after === 'RECEIVED' ? 3 : 0));
        expect(await db.stockMovement.count({ where: { reference: created.body.id } })).toBe(after === 'RECEIVED' ? 2 : 0);
        expect(await db.auditLog.count({ where: { targetId: created.body.id } })).toBe(2);
      }
    });

    it('dos compras del mismo producto recibidas a la vez suman las dos', async () => {
      const first = (await create(order(alphaStock))).body;
      const second = (await create(order(alphaStock))).body;
      const rice = await stockOf(alphaStock.rice);

      const results = await Promise.all([receive(first.id), receive(second.id)]);

      expect(results.map((res) => res.status)).toEqual([200, 200]);
      expect(await stockOf(alphaStock.rice)).toBe(rice + 6);
    });

    it('repetir la misma Idempotency-Key devuelve la misma respuesta sin sumar otra vez', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const rice = await stockOf(alphaStock.rice);
      const key = randomUUID();

      const first = await receive(purchase.id, owner, key);
      const again = await receive(purchase.id, owner, key);

      expect([first.status, again.status]).toEqual([200, 200]);
      expect(again.body).toEqual(first.body);
      expect(await stockOf(alphaStock.rice)).toBe(rice + 3);
    });

    it('si la Entrada pasaría el stock del máximo es 422 y la compra sigue pendiente', async () => {
      const full = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Tornillo', costPrice: 1, salePrice: 2, currentStock: 2_147_483_647 },
      });
      const created = await create(order(alphaStock, { items: [{ productId: full.id, quantity: 1, unitCost: 1 }] }));

      const res = await receive(created.body.id);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El stock de Tornillo pasaría de 2.147.483.647 unidades, el máximo que se puede registrar');
      expect((await send('get', PURCHASE, owner, { id: created.body.id })).body.status).toBe('PENDING');
    });

    it('con un producto eliminado dice cuál impide recibirla y no suma nada', async () => {
      const gone = async (name: string) =>
        db.product.create({ data: { organizationId: alpha.organization.id, name, costPrice: 1, salePrice: 2 } });
      const soap = await gone('Jabón azul');
      const salt = await gone('Sal marina');
      const items = [alphaStock.rice, soap.id, salt.id].map((productId) => ({ productId, quantity: 1, unitCost: 1 }));
      const created = await create(order(alphaStock, { items }));
      const remove = (id: string) => db.product.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
      const before = await stockOf(alphaStock.rice);

      await remove(soap.id);
      const one = await receive(created.body.id);
      await remove(salt.id);
      const two = await receive(created.body.id);

      expect([one.status, two.status]).toEqual([422, 422]);
      expect(one.body.detail).toBe('No se puede recibir la compra porque este producto fue eliminado: Jabón azul');
      expect(two.body.detail).toBe(
        'No se puede recibir la compra porque estos productos fueron eliminados: Jabón azul, Sal marina',
      );
      expect(await stockOf(alphaStock.rice)).toBe(before);
    });

    it('una compra cancelada no se recibe', async () => {
      const { body: purchase } = await create(order(alphaStock));
      expect((await cancel(purchase.id, 'El proveedor no tenía')).status).toBe(200);

      const res = await receive(purchase.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('No se puede recibir una compra cancelada');
    });

    it('sin Idempotency-Key es 422', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const res = await send('post', RECEIVE, owner, { id: purchase.id, key: null });
      expect(res.status).toBe(422);
    });
  });

  describe('POST /purchases/{id}/cancel', () => {
    it('cancela una pendiente y guarda el motivo en sus notas', async () => {
      const { body: purchase } = await create(order(alphaStock, { notes: 'Pedido urgente' }));
      const rice = await stockOf(alphaStock.rice);

      const res = await cancel(purchase.id, 'El proveedor no tenía');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'CANCELLED', notes: 'Pedido urgente\nCANCELADO: El proveedor no tenía' });
      expect(await stockOf(alphaStock.rice)).toBe(rice);
    });

    it('una compra recibida no se cancela: indica registrar una Salida o un Ajuste', async () => {
      const { body: purchase } = await create(order(alphaStock));
      await receive(purchase.id);
      const rice = await stockOf(alphaStock.rice);

      const res = await cancel(purchase.id, 'Ya no la quiero');

      expect(res.status).toBe(409);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(res.body).toMatchObject({
        type: 'urn:pos-agil:problem:conflict',
        detail:
          'No se puede cancelar una compra recibida: su mercancía ya entró al inventario. Para deshacerla, registra una Salida o un Ajuste de stock',
      });
      expect(await stockOf(alphaStock.rice)).toBe(rice);
      expect((await send('get', PURCHASE, owner, { id: purchase.id })).body.status).toBe('RECEIVED');
    });

    it('un campo desconocido responde 422 y la compra sigue pendiente', async () => {
      const { body: purchase } = await create(order(alphaStock));

      const res = await send('post', CANCEL, owner, { id: purchase.id, body: { reason: 'No llegó', zzz: 1 }, key: null });

      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
      expect((await send('get', PURCHASE, owner, { id: purchase.id })).body).toMatchObject({ status: 'PENDING', notes: null });
    });

    it('cancelar dos veces es 409, y sin motivo es 422', async () => {
      const { body: purchase } = await create(order(alphaStock));
      expect((await cancel(purchase.id, '   ')).status).toBe(422);
      expect((await cancel(purchase.id, 'Duplicada')).status).toBe(200);
      const stored = () =>
        Promise.all([
          db.purchase.findUniqueOrThrow({ where: { id: purchase.id } }),
          db.auditLog.count({ where: { targetId: purchase.id } }),
        ]);
      const before = await stored();

      const again = await cancel(purchase.id, 'Duplicada');

      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('La compra ya está cancelada');
      expect(await stored()).toEqual(before);
    });
  });

  describe('auditoría', () => {
    const auditsOf = (targetId: string) =>
      db.auditLog.findMany({
        where: { targetId, NOT: { metadata: { path: ['event'], equals: 'purchase.created' } } },
        select: { actorUserId: true, targetType: true, metadata: true, oldValues: true, newValues: true },
      });

    it('recibir deja quién, qué compra, su total y los cambios de costo', async () => {
      const created = await create(order(alphaStock));

      await receive(created.body.id);

      expect(await auditsOf(created.body.id)).toEqual([
        {
          actorUserId: alpha.owner.id,
          targetType: 'purchase',
          metadata: { event: 'purchase.received', channel: 'APP' },
          oldValues: { status: 'PENDING' },
          newValues: {
            status: 'RECEIVED',
            purchaseNumber: created.body.purchaseNumber,
            total: 20_501.5,
            costChanges: expect.any(Array),
          },
        },
      ]);
    });

    it('cancelar deja quién, qué compra, su total y el motivo', async () => {
      const created = await create(order(alphaStock));

      await cancel(created.body.id, 'No llegó');

      expect(await auditsOf(created.body.id)).toEqual([
        {
          actorUserId: alpha.owner.id,
          targetType: 'purchase',
          metadata: { event: 'purchase.cancelled', channel: 'APP' },
          oldValues: { status: 'PENDING' },
          newValues: { status: 'CANCELLED', purchaseNumber: created.body.purchaseNumber, total: 20_501.5, reason: 'No llegó' },
        },
      ]);
    });
  });

  describe('GET /purchases y /purchases/{id}', () => {
    it('lista de la más reciente a la más antigua, por páginas, sin repetir ni saltar', async () => {
      const all = await send('get', PURCHASES, owner, { key: null, query: { limit: 100 } });
      const firstPage = await send('get', PURCHASES, owner, { key: null, query: { limit: 2 } });
      const secondPage = await send('get', PURCHASES, owner, {
        key: null,
        query: { limit: 2, cursor: firstPage.body.pageInfo.nextCursor },
      });

      expect(all.status).toBe(200);
      const ids = (res: request.Response) => (res.body.data as { id: string }[]).map((item) => item.id);
      expect([...ids(firstPage), ...ids(secondPage)]).toEqual(ids(all).slice(0, 4));
      expect(all.body.data[0]).toEqual({
        id: expect.any(String),
        purchaseNumber: expect.any(String),
        status: expect.any(String),
        kind: 'PURCHASE',
        stillOwed: false,
        balanceDate: null,
        total: expect.any(Number),
        purchaseDate: expect.any(String),
        receivedDate: null,
        supplier: { id: alphaStock.supplierId, name: 'Distribuidora Andina' },
        itemCount: 2,
        paid: 0,
        discounted: 0,
        balance: 0,
        paymentStatus: null,
        overdue: 0,
        createdAt: expect.any(String),
      });
    });

    it('filtra por estado, proveedor y fecha', async () => {
      const other = await db.supplier.create({ data: { organizationId: alpha.organization.id, name: 'Lácteos del Valle' } });
      const { body: mine } = await create(order(alphaStock, { supplierId: other.id, purchaseDate: '2026-03-15T12:00:00-05:00' }));
      const { body: received } = await create(order(alphaStock, { supplierId: other.id }));
      await receive(received.id);

      const bySupplier = await send('get', PURCHASES, owner, { key: null, query: { supplierId: other.id } });
      expect(bySupplier.body.data.map((item: { id: string }) => item.id).sort()).toEqual([mine.id, received.id].sort());

      const pending = await send('get', PURCHASES, owner, { key: null, query: { supplierId: other.id, status: 'PENDING' } });
      expect(pending.body.data.map((item: { id: string }) => item.id)).toEqual([mine.id]);

      const march = await send('get', PURCHASES, owner, { key: null, query: { from: '2026-03-15', to: '2026-03-15' } });
      expect(march.body.data.map((item: { id: string }) => item.id)).toEqual([mine.id]);
      const before = await send('get', PURCHASES, owner, { key: null, query: { to: '2026-03-14' } });
      expect(before.body.data).toEqual([]);
    });

    it('un cursor que no es de esta lista es 400 o 422', async () => {
      const res = await send('get', PURCHASES, owner, { key: null, query: { cursor: 'no-es-un-cursor' } });
      expect([400, 422]).toContain(res.status);
    });

    it('el detalle trae los productos; la de otra organización es 404', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const res = await send('get', PURCHASE, owner, { id: purchase.id, key: null });
      expect(res.status).toBe(200);
      expect(res.body).toEqual(purchase);
      expect(res.body.supplier).toEqual({
        id: expect.any(String),
        name: 'Distribuidora Andina',
        contactName: null,
        taxId: null,
        email: null,
      });
      expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(res.body.createdAt).getTime());

      const foreign = await send('get', PURCHASE, betaOwner, { id: purchase.id, key: null });
      expect(foreign.status).toBe(404);
      expect(foreign.body.detail).toBe('Compra no encontrada');
    });
  });

  describe('aislamiento y rol', () => {
    it('el propietario de otra organización no la ve, ni la recibe, ni la cancela', async () => {
      const { body: purchase } = await create(order(alphaStock));
      const rice = await stockOf(alphaStock.rice);

      const list = await send('get', PURCHASES, betaOwner, { key: null, query: { limit: 100 } });
      expect(list.body.data.map((item: { id: string }) => item.id)).not.toContain(purchase.id);
      expect((await receive(purchase.id, betaOwner)).status).toBe(404);
      expect((await cancel(purchase.id, 'Ajena', betaOwner)).status).toBe(404);
      expect(await stockOf(alphaStock.rice)).toBe(rice);
    });

    it('el administrador recibe 403 en todas', async () => {
      const { body: purchase } = await create(order(alphaStock));

      const results = [
        await send('get', PURCHASES, admin, { key: null }),
        await send('get', PURCHASE, admin, { id: purchase.id, key: null }),
        await receive(purchase.id, admin),
        await cancel(purchase.id, 'No', admin),
      ];

      expect(results.map((res) => res.status)).toEqual([403, 403, 403, 403]);
      expect((await send('get', PURCHASE, owner, { id: purchase.id, key: null })).body.status).toBe('PENDING');
    });
  });

  describe('Precio bajo el costo al recibir', () => {
    const priced = async (name: string, costPrice: number, salePrice: number, isActive = true) =>
      (
        await db.product.create({
          data: { organizationId: alpha.organization.id, name, costPrice, salePrice, currentStock: 10, isActive },
          select: { id: true },
        })
      ).id;

    const buy = async (items: { productId: string; unitCost: number }[]) => {
      const created = await create({
        supplierId: alphaStock.supplierId,
        items: items.map((item) => ({ ...item, quantity: 10 })),
      });
      expect(created.status).toBe(201);
      return created.body.id as string;
    };

    it('trae los productos de esa compra que quedaron bajo el costo, también los que ya lo estaban', async () => {
      const soap = await priced('Jabón', 1_000, 1_200);
      const coffee = await priced('Café', 3_000, 2_500);
      const salt = await priced('Sal', 1_000, 1_500);
      const sugar = await priced('Azúcar', 1_000, 2_000);
      const off = await priced('Vinagre', 1_000, 1_100);
      await priced('Fuera de la compra', 5_000, 100);
      const id = await buy([
        { productId: soap, unitCost: 2_000 },
        { productId: coffee, unitCost: 3_200 },
        { productId: salt, unitCost: 2_000 },
        { productId: sugar, unitCost: 1_100 },
        { productId: off, unitCost: 3_000 },
      ]);
      await db.product.update({ where: { id: off }, data: { isActive: false } });
      const key = randomUUID();

      const res = await receive(id, owner, key);

      expect(res.status).toBe(200);
      expect(res.body.belowCost).toEqual([
        { id: coffee, name: 'Café', previousCost: 3_000, costPrice: 3_100, salePrice: 2_500, lossPerUnit: 600, alreadyBelowCost: true },
        { id: soap, name: 'Jabón', previousCost: 1_000, costPrice: 1_500, salePrice: 1_200, lossPerUnit: 300, alreadyBelowCost: false },
      ]);
      expect((await receive(id, owner, key)).body.belowCost).toEqual(res.body.belowCost);
      expect(await stockOf(soap)).toBe(20);
    });

    it('sin productos bajo el costo la lista llega vacía', async () => {
      const tea = await priced('Té', 1_000, 2_000);

      const res = await receive(await buy([{ productId: tea, unitCost: 1_200 }]));

      expect(res.status).toBe(200);
      expect(res.body.belowCost).toEqual([]);
    });
  });

  it('@pos/api-client crea, recibe y lee una compra', async () => {
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });
      const headers = () => ({ 'Idempotency-Key': newIdempotencyKey() });

      const created = await unwrap(
        api.POST('/api/v1/purchases', {
          params: { header: headers() },
          body: { supplierId: betaStock.supplierId, items: [{ productId: betaStock.oil, quantity: 4, unitCost: 7_000 }] },
        }),
      );
      await unwrap(api.POST('/api/v1/purchases/{id}/receive', { params: { path: { id: created.id }, header: headers() } }));
      const page = await unwrap(api.GET('/api/v1/purchases', { params: { query: { status: 'RECEIVED' } } }));

      expect(page.data).toMatchObject([{ id: created.id, status: 'RECEIVED', total: 28_000, itemCount: 1 }]);
      expect(await stockOf(betaStock.oil)).toBe(14);
    } finally {
      await server.close();
    }
  });
});
