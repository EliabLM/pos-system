import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

interface Line {
  productId: string;
  quantity: number;
  unitCost: number;
}

describe('recibir una compra recalcula el costo promedio (#598)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let owner: string;
  let contract: OpenApiDocument;
  let supplierId: string;
  let cash: string;
  let seller: string;

  const send = async (method: 'get' | 'post' | 'patch', path: string, body?: object, key: string | null = randomUUID()) => {
    let pending = request(app)[method](`/api/v1${path}`).set('cookie', owner);
    if (key) pending = pending.set('idempotency-key', key);
    const res = await (body ? pending.send(body) : pending);
    if (res.status >= 300) throw new Error(`${method} ${path} ${res.status}: ${res.text}`);
    return res;
  };

  const product = async (name: string, costPrice: number, currentStock: number) =>
    (
      await db.product.create({
        data: { organizationId: alpha.organization.id, name, costPrice, salePrice: 5_000, currentStock },
      })
    ).id;

  const receive = async (items: Line[]) => {
    const created = await send('post', '/purchases', { supplierId, items });
    await send('post', `/purchases/${created.body.id}/receive`);
    return created.body as { id: string; purchaseNumber: string };
  };

  const costOf = async (productId: string) => {
    const res = await send('get', `/products/${productId}`, undefined, null);
    return res.body.costPrice as number;
  };

  const receiptAudit = async (purchaseId: string) =>
    db.auditLog.findFirstOrThrow({
      where: { targetId: purchaseId, metadata: { path: ['event'], equals: 'purchase.received' } },
      select: { oldValues: true, newValues: true } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-costo-promedio');
    owner = await signIn(app, alpha.owner.email);
    const organizationId = alpha.organization.id;
    supplierId = (await db.supplier.create({ data: { organizationId, name: 'Distribuidora del Valle' } })).id;
    cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    seller = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
    const caja = await db.cashRegister.create({ data: { organizationId, storeId: alpha.store.id, name: 'Caja costo promedio' } });
    await send('post', '/shifts', { cashRegisterId: caja.id, base: 0 });
  });

  afterAll(async () => {
    const where = { organizationId: alpha.organization.id };
    await db.auditLog.deleteMany({ where });
    await db.stockMovement.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.supplier.deleteMany({ where });
    await fixtures.cleanUp();
  });

  it('con 10 unidades a $1.000, recibir 10 a $1.400 deja el costo en $1.200 y el stock en 20', async () => {
    const rice = await product('Arroz', 1_000, 10);

    await receive([{ productId: rice, quantity: 10, unitCost: 1_400 }]);

    expect(await costOf(rice)).toBe(1_200);
    expect((await db.product.findUniqueOrThrow({ where: { id: rice } })).currentStock).toBe(20);
  });

  it('con stock 0 el costo pasa a ser el de la compra, aunque el producto tuviera otro', async () => {
    const oil = await product('Aceite', 9_999, 0);

    await receive([{ productId: oil, quantity: 3, unitCost: 1_234.56 }]);

    expect(await costOf(oil)).toBe(1_234.56);
  });

  it('redondea a 2 decimales, mitad hacia arriba', async () => {
    const third = await product('Panela', 100, 1);
    const half = await product('Café', 10, 3);

    await receive([
      { productId: third, quantity: 2, unitCost: 200 },
      { productId: half, quantity: 1, unitCost: 10.02 },
    ]);

    expect(await costOf(third)).toBe(166.67);
    expect(await costOf(half)).toBe(10.01);
  });

  it('dos líneas del mismo producto se promedian en el orden de la compra con lo que había', async () => {
    const sugar = await product('Azúcar', 1_000, 10);
    const salt = await product('Sal', 1_000, 1);
    const flour = await product('Harina', 1_000, 1);

    await receive([
      { productId: sugar, quantity: 5, unitCost: 1_600 },
      { productId: sugar, quantity: 5, unitCost: 2_200 },
      { productId: salt, quantity: 1, unitCost: 1_000.01 },
      { productId: salt, quantity: 2, unitCost: 1_000 },
      { productId: flour, quantity: 2, unitCost: 1_000 },
      { productId: flour, quantity: 1, unitCost: 1_000.01 },
    ]);

    expect(await costOf(sugar)).toBe(1_450);
    expect(await costOf(salt)).toBe(1_000.01);
    expect(await costOf(flour)).toBe(1_000);
  });

  it('la Entrada, la Salida, el Ajuste y la anulación de una venta no cambian el costo; la recepción parte del stock que dejaron', async () => {
    const beans = await product('Fríjol', 1_000, 10);
    await send('post', '/stock-movements/entries', { items: [{ productId: beans, quantity: 5 }], reason: 'Llegó sin compra' });
    await send('post', '/stock-movements/exits', { items: [{ productId: beans, quantity: 3 }], reason: 'Dañado' });
    await send('post', '/stock-movements/adjustments', { items: [{ productId: beans, quantity: 8 }], reason: 'Conteo' });
    const sale = await send('post', '/sales', {
      sellerId: seller,
      status: 'PAID',
      items: [{ productId: beans, quantity: 2 }],
      payments: [{ paymentMethodId: cash, amount: 10_000 }],
    });
    await send('post', `/sales/${sale.body.id}/cancel`, { reason: 'Cliente devolvió todo' });

    expect(await costOf(beans)).toBe(1_000);

    await receive([{ productId: beans, quantity: 2, unitCost: 2_000 }]);

    expect(await costOf(beans)).toBe(1_200);
  });

  it('deshacer una compra recibida no revierte el costo, y la edición a mano es la base del siguiente promedio', async () => {
    const corn = await product('Maíz', 1_000, 10);
    await receive([{ productId: corn, quantity: 10, unitCost: 1_400 }]);

    await send('post', '/stock-movements/exits', { items: [{ productId: corn, quantity: 10 }], reason: 'Devuelta al proveedor' });
    expect(await costOf(corn)).toBe(1_200);

    await send('patch', `/products/${corn}`, { costPrice: 900 }, null);
    await receive([{ productId: corn, quantity: 10, unitCost: 1_100 }]);

    expect(await costOf(corn)).toBe(1_000);
  });

  it('la ganancia de una venta hecha antes de la recepción no cambia', async () => {
    const lentils = await product('Lenteja', 1_000, 10);
    await send('post', '/sales', {
      sellerId: seller,
      status: 'PAID',
      items: [{ productId: lentils, quantity: 2 }],
      payments: [{ paymentMethodId: cash, amount: 10_000 }],
    });
    const soldOf = async () => {
      const res = await send('get', `/reports/financial/profitability?from=${today}&to=${today}`, undefined, null);
      return (res.body.byProduct as { productId: string; cost: number; profit: number }[]).find((row) => row.productId === lentils);
    };
    const before = await soldOf();

    await receive([{ productId: lentils, quantity: 8, unitCost: 3_000 }]);

    expect(await costOf(lentils)).toBe(2_000);
    expect(before).toMatchObject({ cost: 2_000, profit: 8_000 });
    expect(await soldOf()).toEqual(before);
  });

  describe('auditoría de la recepción', () => {
    it('guarda por producto el costo anterior y el nuevo, y no anota el producto cuyo costo no cambia', async () => {
      const rice = await product('Arroz integral', 1_000, 10);
      const same = await product('Avena', 1_000, 2);
      const fresh = await product('Quinua', 0, 0);

      const purchase = await receive([
        { productId: same, quantity: 1, unitCost: 1_000.01 },
        { productId: rice, quantity: 10, unitCost: 1_400 },
        { productId: fresh, quantity: 4, unitCost: 2_500 },
      ]);

      expect(await costOf(same)).toBe(1_000);
      expect((await receiptAudit(purchase.id)).newValues).toEqual({
        status: 'RECEIVED',
        purchaseNumber: purchase.purchaseNumber,
        total: 25_000.01,
        costChanges: [
          { productId: rice, previousCost: 1_000, newCost: 1_200 },
          { productId: fresh, previousCost: 0, newCost: 2_500 },
        ],
      });
    });

    it('sin ningún costo que cambie, el evento no lleva cambios de costo', async () => {
      const water = await product('Agua', 500, 4);

      const purchase = await receive([{ productId: water, quantity: 6, unitCost: 500 }]);

      expect((await receiptAudit(purchase.id)).newValues).toEqual({
        status: 'RECEIVED',
        purchaseNumber: purchase.purchaseNumber,
        total: 3_000,
      });
    });

    it('la Auditoría describe el costo anterior y el nuevo de cada producto por su nombre', async () => {
      const milk = await product('Leche', 3_000, 10);
      const purchase = await receive([{ productId: milk, quantity: 10, unitCost: 3_500 }]);

      const res = await request(app)
        .get('/api/v1/audit-logs')
        .query({ event: 'purchase.received', limit: 100 })
        .set('cookie', owner);

      assertMatchesContract(contract, res, 'get', '/api/v1/audit-logs');
      const entry = (res.body.data as { description: string }[]).find((row) => row.description.startsWith(purchase.purchaseNumber));
      expect(entry?.description).toBe(
        `${purchase.purchaseNumber} por ${peso.format(35_000)} · costo promedio de Leche: ${peso.format(3_000)} → ${peso.format(3_250)}`,
      );
    });
  });
});
