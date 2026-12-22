import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const MOVEMENTS = '/api/v1/stock-movements';
const ENTRIES = '/api/v1/stock-movements/entries';
const EXITS = '/api/v1/stock-movements/exits';
const ADJUSTMENTS = '/api/v1/stock-movements/adjustments';
const MOVEMENT = '/api/v1/stock-movements/{id}';

type WritePath = typeof ENTRIES | typeof EXITS | typeof ADJUSTMENTS;

describe('movimientos de stock por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const newProduct = async (currentStock: number, tenant = alpha, name = `Producto ${randomUUID().slice(0, 6)}`) =>
    (
      await db.product.create({
        data: { organizationId: tenant.organization.id, name, costPrice: 1000, salePrice: 2000, currentStock },
        select: { id: true },
      })
    ).id;

  const stockOf = async (id: string) =>
    (await db.product.findUniqueOrThrow({ where: { id }, select: { currentStock: true } })).currentStock;
  const movementAudits = async (productIds: string[]) => {
    const movements = await db.stockMovement.findMany({ where: { productId: { in: productIds } }, select: { id: true } });
    return db.auditLog.findMany({
      where: {
        targetId: { in: movements.map((movement) => movement.id) },
        metadata: { path: ['event'], equals: 'stock_movement.created' },
      },
    });
  };

  const write = async (path: WritePath, body: object, { cookie = owner, key = randomUUID() } = {}) => {
    const res = await request(app).post(path).set({ cookie, 'idempotency-key': key }).send(body);
    assertMatchesContract(contract, res, 'post', path);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  const sellTwo = async (productId: string) => {
    const organizationId = alpha.organization.id;
    const post = async (path: string, body: object) => {
      const res = await request(app).post(path).set({ cookie: owner, 'idempotency-key': randomUUID() }).send(body);
      if (res.status >= 300) throw new Error(`${path} ${res.status}: ${res.text}`);
      return res.body as { id: string };
    };
    const caja = await db.cashRegister.create({
      data: { organizationId, storeId: alpha.store.id, name: `Caja ${randomUUID()}` },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${randomUUID().slice(0, 6)}` } });
    const customer = await db.customer.create({ data: { organizationId, firstName: 'Cliente', lastName: 'Prueba' } });
    const current = await request(app).get('/api/v1/shifts/current').set('cookie', owner);
    if (!current.body.shift) await post('/api/v1/shifts', { cashRegisterId: caja.id, base: 0 });
    const sale = await post('/api/v1/sales', {
      sellerId: seller.id,
      customerId: customer.id,
      status: 'CREDIT',
      dueDate: '2027-01-15',
      items: [{ productId, quantity: 2 }],
      payments: [],
    });
    return { id: sale.id, cancel: () => post(`/api/v1/sales/${sale.id}/cancel`, { reason: 'Error al cobrar' }) };
  };

  const lastMovementOf = async (productId: string) => {
    const page = await request(app).get(MOVEMENTS).query({ productId, limit: 1 }).set('cookie', owner);
    return page.body.data[0] as { id: string };
  };

  const receivePurchase = async (productId: string) => {
    const supplier = await db.supplier.create({
      data: { organizationId: alpha.organization.id, name: `Proveedor ${randomUUID()}` },
    });
    const post = async (path: string, body?: object) => {
      const res = await request(app).post(path).set({ cookie: owner, 'idempotency-key': randomUUID() }).send(body);
      if (res.status >= 300) throw new Error(`${path} ${res.status}: ${res.text}`);
      return res.body as { id: string; purchaseNumber: string };
    };
    const purchase = await post('/api/v1/purchases', {
      supplierId: supplier.id,
      items: [{ productId, quantity: 2, unitCost: 1000 }],
    });
    await post(`/api/v1/purchases/${purchase.id}/receive`);
    return purchase;
  };

  describe('POST /stock-movements/entries', () => {
    it('una Entrada suma al stock y guarda el stock anterior y el nuevo', async () => {
      const productId = await newProduct(4);

      const res = await write(ENTRIES, { items: [{ productId, quantity: 3 }], reason: 'Llegó sin compra' });

      expect(res.status).toBe(201);
      expect(res.body.movements).toEqual([
        {
          id: expect.any(String),
          type: 'IN',
          quantity: 3,
          previousStock: 4,
          newStock: 7,
          reason: 'Llegó sin compra',
          reference: null,
          storeId: null,
          createdAt: expect.any(String),
          product: { id: productId, name: expect.any(String), sku: null, imageUrl: null },
          user: { id: alpha.owner.id, name: alpha.owner.name, email: alpha.owner.email },
        },
      ]);
      expect(await stockOf(productId)).toBe(7);
    });

    it('registra varios productos a la vez y deja cada ajuste manual en la auditoría', async () => {
      const first = await newProduct(0);
      const second = await newProduct(10);

      const res = await write(ENTRIES, {
        items: [
          { productId: second, quantity: 5 },
          { productId: first, quantity: 2 },
        ],
        reference: '  ',
        storeId: alpha.store.id,
      });

      expect(res.status).toBe(201);
      expect(res.body.movements).toHaveLength(2);
      expect(res.body.movements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ product: expect.objectContaining({ id: first }), previousStock: 0, newStock: 2 }),
          expect.objectContaining({ product: expect.objectContaining({ id: second }), previousStock: 10, newStock: 15 }),
        ]),
      );
      expect(res.body.movements[0]).toMatchObject({ reference: null, storeId: alpha.store.id });
      expect([await stockOf(first), await stockOf(second)]).toEqual([2, 15]);
      const audits = await movementAudits([first, second]);
      expect(audits.map((row) => row.newValues)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ productId: first, type: 'IN', quantity: 2, previousStock: 0, newStock: 2 }),
          expect.objectContaining({ productId: second, type: 'IN', quantity: 5, previousStock: 10, newStock: 15 }),
        ]),
      );
      expect(audits).toHaveLength(2);
      expect(audits.every((row) => row.actorUserId === alpha.owner.id && row.theme === 'INVENTORY')).toBe(true);
      expect(audits.every((row) => row.oldValues === null)).toBe(true);
    });

    it('rechaza una cantidad de 0, una tienda o un producto de otra organización', async () => {
      const productId = await newProduct(1);
      const foreign = await newProduct(1, beta);

      const zero = await write(ENTRIES, { items: [{ productId, quantity: 0 }] });
      const store = await write(ENTRIES, { items: [{ productId, quantity: 1 }], storeId: beta.store.id });
      const product = await write(ENTRIES, { items: [{ productId: foreign, quantity: 1 }] });

      expect(zero.status).toBe(422);
      expect(zero.body.errors).toEqual([{ field: 'items.0.quantity', message: 'La cantidad debe ser mayor a 0' }]);
      expect(store.status).toBe(422);
      expect(store.body.detail).toBe('La tienda especificada no existe');
      expect(product.status).toBe(422);
      expect([await stockOf(productId), await stockOf(foreign)]).toEqual([1, 1]);
    });
  });

  it.each([ENTRIES, EXITS, ADJUSTMENTS] as const)(
    '%s responde 422 a un campo desconocido, en el cuerpo o en un ítem, y no mueve nada',
    async (path) => {
      const productId = await newProduct(5);
      const item = { productId, quantity: 1 };

      const inBody = await write(path, { items: [item], zzz: 1 });
      const inItem = await write(path, { items: [{ ...item, zzz: 1 }] });

      for (const res of [inBody, inItem]) {
        expect(res.status).toBe(422);
        expect(res.body.type).toBe('urn:pos-agil:problem:validation');
      }
      expect(await stockOf(productId)).toBe(5);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(0);
    },
  );

  describe('tope del stock', () => {
    const tooMuch = (name: string) => `El stock de ${name} pasaría de 2.147.483.647 unidades, el máximo que se puede registrar`;

    it('rechaza con 422 la Entrada o el lote que pasaría el stock del máximo, sin mover ningún producto', async () => {
      const other = await newProduct(1);
      const full = await newProduct(2_147_483_000, alpha, 'Tornillo');
      const batch = await newProduct(0, alpha, 'Arandela');

      const entry = await write(ENTRIES, {
        items: [
          { productId: other, quantity: 1 },
          { productId: full, quantity: 648 },
        ],
      });
      const repeated = await write(ENTRIES, {
        items: Array.from({ length: 3 }, () => ({ productId: batch, quantity: 1_000_000_000 })),
      });

      expect(entry.status).toBe(422);
      expect(entry.body.detail).toBe(tooMuch('Tornillo'));
      expect(repeated.status).toBe(422);
      expect(repeated.body.detail).toBe(tooMuch('Arandela'));
      expect([await stockOf(other), await stockOf(full), await stockOf(batch)]).toEqual([1, 2_147_483_000, 0]);
    });

    it('acepta la Entrada que llega justo al máximo', async () => {
      const productId = await newProduct(2_147_483_000);

      const res = await write(ENTRIES, { items: [{ productId, quantity: 647 }] });

      expect(res.status).toBe(201);
      expect(await stockOf(productId)).toBe(2_147_483_647);
    });
  });

  describe('POST /stock-movements/exits', () => {
    it('una Salida resta del stock', async () => {
      const productId = await newProduct(5);

      const res = await write(EXITS, { items: [{ productId, quantity: 5 }], reason: 'Producto dañado' });

      expect(res.status).toBe(201);
      expect(res.body.movements[0]).toMatchObject({ type: 'OUT', quantity: 5, previousStock: 5, newStock: 0 });
      expect(await stockOf(productId)).toBe(0);
    });

    it('rechaza con un problema 409 la Salida a la que no le alcanza el stock, sin mover ningún producto', async () => {
      const enough = await newProduct(9);
      const short = await newProduct(2, alpha, 'Bota corta');

      const res = await write(EXITS, {
        items: [
          { productId: enough, quantity: 1 },
          { productId: short, quantity: 3 },
        ],
      });

      expect(res.status).toBe(409);
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(res.body).toMatchObject({
        status: 409,
        detail: 'Stock insuficiente para Bota corta. Disponible: 2, Requerido: 3',
        shortages: [{ productId: short, productName: 'Bota corta', requested: 3, available: 2 }],
      });
      expect([await stockOf(enough), await stockOf(short)]).toEqual([9, 2]);
      expect(await db.stockMovement.count({ where: { productId: { in: [enough, short] } } })).toBe(0);
    });
  });

  describe('POST /stock-movements/adjustments', () => {
    it('un Ajuste fija la cantidad contada, aunque sea 0', async () => {
      const counted = await newProduct(7);
      const empty = await newProduct(4);

      const res = await write(ADJUSTMENTS, {
        items: [
          { productId: counted, quantity: 12 },
          { productId: empty, quantity: 0 },
        ],
        reason: 'Conteo de diciembre',
      });

      expect(res.status).toBe(201);
      expect(res.body.movements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'ADJUSTMENT', product: expect.objectContaining({ id: counted }), quantity: 12, previousStock: 7, newStock: 12 }),
          expect.objectContaining({ type: 'ADJUSTMENT', product: expect.objectContaining({ id: empty }), quantity: 0, previousStock: 4, newStock: 0 }),
        ]),
      );
      expect([await stockOf(counted), await stockOf(empty)]).toEqual([12, 0]);
      expect(await movementAudits([counted, empty])).toHaveLength(2);
    });

    it('rechaza un Ajuste con el mismo producto dos veces o una cantidad negativa', async () => {
      const productId = await newProduct(3);

      const twice = await write(ADJUSTMENTS, {
        items: [
          { productId, quantity: 1 },
          { productId, quantity: 2 },
        ],
      });
      const negative = await write(ADJUSTMENTS, { items: [{ productId, quantity: -1 }] });

      expect(twice.status).toBe(422);
      expect(twice.body.detail).toBe('Un Ajuste no puede llevar el mismo producto dos veces');
      expect(negative.status).toBe(422);
      expect(await stockOf(productId)).toBe(3);
    });
  });

  describe('motivo reservado', () => {
    it('rechaza con 422 el motivo de la Entrada automática en lo que se registra a mano', async () => {
      const productId = await newProduct(5);

      for (const path of [ENTRIES, EXITS, ADJUSTMENTS] as const) {
        const res = await write(path, {
          items: [{ productId, quantity: 1 }],
          reason: '  entrada AUTOMÁTICA por venta sin stock ',
        });
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe(
          'El motivo "Entrada automática por venta sin stock" está reservado para el sistema. Escribe otro',
        );
      }
      expect(await stockOf(productId)).toBe(5);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(0);
    });

    it('lo rechaza también con la tilde escrita como carácter aparte (NFD)', async () => {
      const productId = await newProduct(5);

      const res = await write(ENTRIES, {
        items: [{ productId, quantity: 1 }],
        reason: 'Entrada automática por venta sin stock'.normalize('NFD'),
      });

      expect(res.status).toBe(422);
      expect(await stockOf(productId)).toBe(5);
    });
  });

  describe('concurrencia', () => {
    it('dos movimientos en paralelo sobre el mismo producto dejan el stock correcto', async () => {
      const productId = await newProduct(10);

      const results = await Promise.all([
        write(ENTRIES, { items: [{ productId, quantity: 5 }] }),
        write(EXITS, { items: [{ productId, quantity: 3 }] }),
        write(ENTRIES, { items: [{ productId, quantity: 1 }] }),
        write(ADJUSTMENTS, { items: [{ productId, quantity: 20 }] }),
        write(EXITS, { items: [{ productId, quantity: 2 }] }),
      ]);

      expect(results.map((res) => res.status)).toEqual([201, 201, 201, 201, 201]);
      const chain = await db.stockMovement.findMany({
        where: { productId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { previousStock: true, newStock: true },
      });
      expect(chain[0]?.previousStock).toBe(10);
      for (let index = 1; index < chain.length; index++) {
        expect(chain[index]?.previousStock).toBe(chain[index - 1]?.newStock);
      }
      expect(await stockOf(productId)).toBe(chain.at(-1)?.newStock);
    });

    it('de dos Salidas que compiten por el mismo stock solo pasa una', async () => {
      const productId = await newProduct(5);

      const results = await Promise.all([
        write(EXITS, { items: [{ productId, quantity: 3 }] }),
        write(EXITS, { items: [{ productId, quantity: 3 }] }),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await stockOf(productId)).toBe(2);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(1);
    });

    it('dos lotes con los mismos productos en orden contrario no se traban', async () => {
      const first = await newProduct(0);
      const second = await newProduct(0);

      const results = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          write(ENTRIES, {
            items:
              index % 2 === 0
                ? [
                    { productId: first, quantity: 1 },
                    { productId: second, quantity: 1 },
                  ]
                : [
                    { productId: second, quantity: 1 },
                    { productId: first, quantity: 1 },
                  ],
          }),
        ),
      );

      expect(results.every((res) => res.status === 201)).toBe(true);
      expect([await stockOf(first), await stockOf(second)]).toEqual([6, 6]);
    });
  });

  describe('Idempotency-Key', () => {
    it('repetir la misma clave no registra dos veces y devuelve la misma respuesta', async () => {
      const productId = await newProduct(1);
      const key = randomUUID();
      const body = { items: [{ productId, quantity: 4 }] };

      const [first, second] = await Promise.all([write(ENTRIES, body, { key }), write(ENTRIES, body, { key })]);
      const third = await write(ENTRIES, body, { key });

      expect([first.status, second.status, third.status]).toEqual([201, 201, 201]);
      expect(second.body).toEqual(first.body);
      expect(third.body).toEqual(first.body);
      expect(await stockOf(productId)).toBe(5);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(1);
    });

    it('la misma clave con otro cuerpo o en otra operación es 422', async () => {
      const productId = await newProduct(5);
      const key = randomUUID();
      await write(ENTRIES, { items: [{ productId, quantity: 1 }] }, { key });

      const other = await write(ENTRIES, { items: [{ productId, quantity: 2 }] }, { key });
      const exit = await write(EXITS, { items: [{ productId, quantity: 1 }] }, { key });

      expect([other.status, exit.status]).toEqual([422, 422]);
      expect(await stockOf(productId)).toBe(6);
    });

    it('es obligatoria en Entrada, Salida y Ajuste', async () => {
      const productId = await newProduct(5);
      for (const path of [ENTRIES, EXITS, ADJUSTMENTS] as const) {
        const res = await request(app).post(path).set('cookie', owner).send({ items: [{ productId, quantity: 1 }] });
        assertMatchesContract(contract, res, 'post', path);
        expect(res.status).toBe(422);
        expect(res.body.errors).toEqual([{ field: 'Idempotency-Key', message: expect.any(String) }]);
      }
      expect(await stockOf(productId)).toBe(5);
    });
  });

  describe('DELETE /stock-movements/{id}', () => {
    const remove = async (id: string, cookie = owner) => {
      const res = await request(app).delete(MOVEMENT.replace('{id}', id)).set('cookie', cookie);
      assertMatchesContract(contract, res, 'delete', MOVEMENT);
      return res;
    };

    it('borra el último movimiento del producto y revierte su stock, con auditoría', async () => {
      const productId = await newProduct(2);
      await write(ENTRIES, { items: [{ productId, quantity: 5 }] });
      const last = await write(ADJUSTMENTS, { items: [{ productId, quantity: 1 }] });

      const res = await remove(last.body.movements[0].id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ productId, currentStock: 7 });
      expect(await stockOf(productId)).toBe(7);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(1);
      const audit = await db.auditLog.findFirstOrThrow({
        where: { targetId: last.body.movements[0].id, metadata: { path: ['event'], equals: 'stock_movement.deleted' } },
      });
      expect([audit.oldValues, audit.newValues]).toEqual([
        expect.objectContaining({ productId, type: 'ADJUSTMENT', quantity: 1, previousStock: 7, newStock: 1, currentStock: 1 }),
        { currentStock: 7 },
      ]);
    });

    it('rechaza con 409 borrar un movimiento que no es el último', async () => {
      const productId = await newProduct(2);
      const first = await write(ENTRIES, { items: [{ productId, quantity: 5 }] });
      await write(EXITS, { items: [{ productId, quantity: 1 }] });

      const res = await remove(first.body.movements[0].id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(
        'Solo se puede eliminar el último movimiento de stock del producto. Para corregir uno anterior, registra un Ajuste',
      );
      expect(await stockOf(productId)).toBe(6);
    });

    it('tras movimientos en paralelo, el último es el que dejó el stock', async () => {
      const productId = await newProduct(10);
      await Promise.all([
        write(ENTRIES, { items: [{ productId, quantity: 5 }] }),
        write(EXITS, { items: [{ productId, quantity: 3 }] }),
        write(ADJUSTMENTS, { items: [{ productId, quantity: 4 }] }),
      ]);
      const page = await request(app).get(MOVEMENTS).query({ productId }).set('cookie', owner);
      const [last, before] = page.body.data;

      expect(last.newStock).toBe(await stockOf(productId));
      expect((await remove(last.id)).body).toEqual({ productId, currentStock: last.previousStock });
      expect(await stockOf(productId)).toBe(before.newStock);
    });

    it('no borra la Entrada automática por venta sin stock', async () => {
      const productId = await newProduct(0);
      const automatic = await db.stockMovement.create({
        data: {
          organizationId: alpha.organization.id,
          productId,
          type: 'IN',
          quantity: 2,
          previousStock: 0,
          newStock: 2,
          reason: 'Entrada automática por venta sin stock',
        },
      });

      const res = await remove(automatic.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('La Entrada automática por venta sin stock no se puede eliminar');
      expect(await db.stockMovement.count({ where: { productId } })).toBe(1);
    });

    it('rechaza con 409 borrar la Salida de una venta y la Entrada de su anulación, sin mover el stock', async () => {
      const productId = await newProduct(5);
      const sale = await sellTwo(productId);

      const sold = await remove((await lastMovementOf(productId)).id);

      expect(sold.status).toBe(409);
      expect(sold.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(sold.body.detail).toBe(
        'Este movimiento viene de una venta y no se puede eliminar. Para corregir el stock, registra un Ajuste',
      );
      expect(await stockOf(productId)).toBe(3);

      await sale.cancel();
      const cancelled = await remove((await lastMovementOf(productId)).id);

      expect(cancelled.status).toBe(409);
      expect(cancelled.body.detail).toBe(sold.body.detail);
      expect(await stockOf(productId)).toBe(5);
      expect(await db.stockMovement.count({ where: { productId } })).toBe(2);
    });

    it('un movimiento a mano con el id de una venta como referencia queda sin poder borrarse', async () => {
      const sale = await sellTwo(await newProduct(5));
      const productId = await newProduct(1);
      const manual = await write(ENTRIES, { items: [{ productId, quantity: 4 }], reference: sale.id });

      const res = await remove(manual.body.movements[0].id);

      expect(res.status).toBe(409);
      expect(await stockOf(productId)).toBe(5);
    });

    it('rechaza con 409 borrar la Entrada de la recepción de una compra, sin mover el stock', async () => {
      const productId = await newProduct(3);
      await receivePurchase(productId);

      const res = await remove((await lastMovementOf(productId)).id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(
        'Este movimiento viene de una compra y no se puede eliminar. Para corregir el stock, registra una Salida o un Ajuste',
      );
      expect(await stockOf(productId)).toBe(5);
    });

    it('borra un movimiento a mano aunque su referencia sea un texto o un id cualquiera', async () => {
      const productId = await newProduct(1);
      for (const reference of ['Factura 123', randomUUID()]) {
        const entry = await write(ENTRIES, { items: [{ productId, quantity: 1 }], reference });
        expect((await remove(entry.body.movements[0].id)).status).toBe(200);
      }
      expect(await stockOf(productId)).toBe(1);
    });

    it('borrar dos veces es 404 y no toca el movimiento que pasa a ser el último', async () => {
      const productId = await newProduct(2);
      await write(ENTRIES, { items: [{ productId, quantity: 5 }] });
      const last = await write(ENTRIES, { items: [{ productId, quantity: 1 }] });
      expect((await remove(last.body.movements[0].id)).status).toBe(200);
      const stored = () =>
        Promise.all([
          stockOf(productId),
          db.stockMovement.findMany({ where: { productId }, orderBy: { id: 'asc' } }),
          db.auditLog.count({ where: { targetId: productId } }),
        ]);
      const before = await stored();

      expect((await remove(last.body.movements[0].id)).status).toBe(404);
      expect(await stored()).toEqual(before);
    });

    it('404 si el movimiento es de otra organización o no existe', async () => {
      const productId = await newProduct(1);
      const mine = await write(ENTRIES, { items: [{ productId, quantity: 1 }] });

      expect((await remove(mine.body.movements[0].id, betaOwner)).status).toBe(404);
      expect((await remove(randomUUID())).status).toBe(404);
      expect(await stockOf(productId)).toBe(2);
    });
  });

  describe('GET /stock-movements', () => {
    const list = async (query: Record<string, string | number>, cookie = owner) => {
      const res = await request(app).get(MOVEMENTS).query(query).set('cookie', cookie);
      assertMatchesContract(contract, res, 'get', MOVEMENTS);
      return res;
    };

    it('lista del más reciente al más antiguo, filtra por producto y tipo y pagina por cursor', async () => {
      const productId = await newProduct(0);
      await write(ENTRIES, { items: [{ productId, quantity: 5 }] });
      await write(EXITS, { items: [{ productId, quantity: 1 }] });
      await write(ENTRIES, { items: [{ productId, quantity: 2 }] });
      await write(ADJUSTMENTS, { items: [{ productId, quantity: 3 }] });

      const all = await list({ productId });
      const entries = await list({ productId, type: 'IN' });
      const first = await list({ productId, limit: 3 });
      const second = await list({ productId, limit: 3, cursor: first.body.pageInfo.nextCursor });

      expect(all.status).toBe(200);
      expect(all.body.data.map((row: { newStock: number }) => row.newStock)).toEqual([3, 6, 4, 5]);
      expect(entries.body.data.map((row: { quantity: number }) => row.quantity)).toEqual([2, 5]);
      expect([...first.body.data, ...second.body.data]).toEqual(all.body.data);
      expect(second.body.pageInfo).toEqual({ nextCursor: null });
      expect((await list({ cursor: 'no-es-un-cursor' })).status).toBe(422);
    });

    it('salta a una página por su número, con el total, y no admite page con cursor', async () => {
      const productId = await newProduct(0);
      await write(ENTRIES, { items: [{ productId, quantity: 5 }] });
      await write(EXITS, { items: [{ productId, quantity: 1 }] });
      await write(ENTRIES, { items: [{ productId, quantity: 2 }] });

      const all = await list({ productId });
      const second = await list({ productId, limit: 1, page: 2 });
      const last = await list({ productId, limit: 1, page: 3 });
      const beyond = await list({ productId, limit: 1, page: 4 });

      expect(second.body.data).toEqual([all.body.data[1]]);
      expect(second.body.summary).toEqual({ count: 3 });
      expect(second.body.pageInfo.nextCursor).not.toBeNull();
      expect(last.body.data).toEqual([all.body.data[2]]);
      expect(last.body.pageInfo).toEqual({ nextCursor: null });
      expect(beyond.body.data).toEqual([]);
      expect((await list({ productId, limit: 1, page: 2, cursor: second.body.pageInfo.nextCursor })).status).toBe(422);
      expect((await list({ productId, page: 0 })).status).toBe(422);
    });

    it('trae el SKU y la imagen del producto y el correo de quien lo registró', async () => {
      const productId = await newProduct(0);
      await db.product.update({ where: { id: productId }, data: { sku: 'SKU-MOV-1', image: '/uploads/foto.webp' } });
      await write(ENTRIES, { items: [{ productId, quantity: 1 }] });

      const { body } = await list({ productId });

      expect(body.data[0].product).toMatchObject({
        id: productId,
        sku: 'SKU-MOV-1',
        imageUrl: expect.stringMatching(/\/uploads\/foto\.webp$/),
      });
      expect(body.data[0].user).toMatchObject({ email: alpha.owner.email });
    });

    it('filtra por fecha en días de Colombia', async () => {
      const productId = await newProduct(0);
      const at = (iso: string, quantity: number) =>
        db.stockMovement.create({
          data: {
            organizationId: alpha.organization.id,
            productId,
            type: 'IN',
            quantity,
            previousStock: 0,
            newStock: quantity,
            createdAt: new Date(iso),
          },
        });
      await at('2026-11-30T23:30:00-05:00', 1);
      await at('2026-12-01T00:30:00-05:00', 2);
      await at('2026-12-02T23:59:00-05:00', 3);
      await at('2026-12-03T00:00:00-05:00', 4);

      const res = await list({ productId, from: '2026-12-01', to: '2026-12-02' });

      expect(res.body.data.map((row: { quantity: number }) => row.quantity)).toEqual([3, 2]);
      expect((await list({ from: '1-12-2026' })).status).toBe(422);
    });

    it('filtra por quien lo registró y busca en el motivo, la referencia y el producto, con el total de lo filtrado', async () => {
      const name = `Panela ${randomUUID().slice(0, 6)}`;
      const productId = await newProduct(0, alpha, name);
      await write(ENTRIES, { items: [{ productId, quantity: 5 }], reason: 'Llegó sin compra' });
      await write(EXITS, { items: [{ productId, quantity: 1 }], reason: 'Bolsa rota', reference: 'ACTA-7' });
      await db.stockMovement.create({
        data: { organizationId: alpha.organization.id, productId, type: 'IN', quantity: 1, previousStock: 4, newStock: 5 },
      });
      const quantities = (res: { body: { data: { quantity: number }[] } }) => res.body.data.map((row) => row.quantity);

      const mine = await list({ productId, userId: alpha.owner.id, limit: 1 });

      expect(mine.body.summary).toEqual({ count: 2 });
      expect(quantities(await list({ productId, search: 'BOLSA' }))).toEqual([1]);
      expect(quantities(await list({ productId, search: 'acta-7' }))).toEqual([1]);
      expect((await list({ search: name.toUpperCase() })).body.summary).toEqual({ count: 3 });
      expect((await list({ productId, userId: alpha.admin.id })).body.summary).toEqual({ count: 0 });
      expect((await list({ userId: 'no-es-un-uuid' })).status).toBe(422);
    });
  });

  describe('GET /stock-movements/{id}', () => {
    const detail = async (id: string, cookie = owner) => {
      const res = await request(app).get(MOVEMENT.replace('{id}', id)).set('cookie', cookie);
      assertMatchesContract(contract, res, 'get', MOVEMENT);
      return res;
    };
    it('el último movimiento hecho a mano se puede eliminar; uno anterior no, y dice por qué', async () => {
      const productId = await newProduct(0);
      const first = await write(ENTRIES, { items: [{ productId, quantity: 5 }], reference: 'ACTA-1' });
      const last = await write(EXITS, { items: [{ productId, quantity: 1 }] });

      const newest = await detail(last.body.movements[0].id);
      const oldest = await detail(first.body.movements[0].id);

      expect(newest.status).toBe(200);
      expect(newest.body).toEqual({ ...last.body.movements[0], source: null, deletion: { allowed: true, reason: null } });
      expect(oldest.body).toMatchObject({
        source: null,
        deletion: {
          allowed: false,
          reason:
            'Solo se puede eliminar el último movimiento de stock del producto. Para corregir uno anterior, registra un Ajuste',
        },
      });
    });

    it('el de una venta o una compra trae su número y no se puede eliminar', async () => {
      const soldId = await newProduct(5);
      const boughtId = await newProduct(0);
      const sale = await sellTwo(soldId);
      const purchase = await receivePurchase(boughtId);
      const { saleNumber } = await db.sale.findUniqueOrThrow({ where: { id: sale.id }, select: { saleNumber: true } });

      expect((await detail((await lastMovementOf(soldId)).id)).body).toMatchObject({
        source: { type: 'sale', id: sale.id, number: saleNumber },
        deletion: { allowed: false, reason: expect.stringContaining('viene de una venta') },
      });
      expect((await detail((await lastMovementOf(boughtId)).id)).body).toMatchObject({
        source: { type: 'purchase', id: purchase.id, number: purchase.purchaseNumber },
        deletion: { allowed: false, reason: expect.stringContaining('viene de una compra') },
      });
    });

    it('la Entrada automática no se puede eliminar aunque sea la última', async () => {
      const productId = await newProduct(0);
      const automatic = await db.stockMovement.create({
        data: {
          organizationId: alpha.organization.id,
          productId,
          type: 'IN',
          quantity: 1,
          previousStock: 0,
          newStock: 1,
          reason: 'Entrada automática por venta sin stock',
        },
      });

      expect((await detail(automatic.id)).body.deletion).toEqual({
        allowed: false,
        reason: 'La Entrada automática por venta sin stock no se puede eliminar',
      });
    });

    it('403 al administrador, 404 si es de otra organización o no existe y 401 sin sesión', async () => {
      const productId = await newProduct(1);
      const mine = await write(ENTRIES, { items: [{ productId, quantity: 1 }] });
      const id = mine.body.movements[0].id;

      expect((await detail(id, admin)).status).toBe(403);
      expect((await detail(id, betaOwner)).status).toBe(404);
      expect((await detail(randomUUID())).status).toBe(404);
      expect((await detail(id, '')).status).toBe(401);
    });
  });

  describe('acceso', () => {
    it('el administrador recibe 403 en todo el inventario', async () => {
      const productId = await newProduct(3);
      const mine = await write(ENTRIES, { items: [{ productId, quantity: 1 }] });

      for (const path of [ENTRIES, EXITS, ADJUSTMENTS] as const) {
        expect((await write(path, { items: [{ productId, quantity: 1 }] }, { cookie: admin })).status).toBe(403);
      }
      const read = await request(app).get(MOVEMENTS).set('cookie', admin);
      assertMatchesContract(contract, read, 'get', MOVEMENTS);
      const remove = await request(app).delete(MOVEMENT.replace('{id}', mine.body.movements[0].id)).set('cookie', admin);
      assertMatchesContract(contract, remove, 'delete', MOVEMENT);

      expect([read.status, remove.status]).toEqual([403, 403]);
      expect(await stockOf(productId)).toBe(4);
    });

    it('cada organización ve y mueve solo lo suyo', async () => {
      const mine = await newProduct(3);
      const theirs = await newProduct(3, beta);
      await write(ENTRIES, { items: [{ productId: theirs, quantity: 1 }] }, { cookie: betaOwner });

      const crossed = await write(EXITS, { items: [{ productId: mine, quantity: 1 }] }, { cookie: betaOwner });
      const page = await request(app).get(MOVEMENTS).query({ limit: 100 }).set('cookie', betaOwner);

      expect(crossed.status).toBe(422);
      expect(await stockOf(mine)).toBe(3);
      expect(page.body.data.map((row: { product: { id: string } }) => row.product.id)).toEqual([theirs]);
    });

    it('sin sesión es 401', async () => {
      const res = await request(app).get(MOVEMENTS);
      assertMatchesContract(contract, res, 'get', MOVEMENTS);
      expect(res.status).toBe(401);
    });
  });
});
