import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';
const ENTRY_REASON = 'Entrada automática por venta sin stock';

interface Shop {
  cash: string;
  seller: string;
  shiftId: string;
}

describe('ventas: el propietario vende sin stock', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaShop: Shop;
  let betaShop: Shop;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const openShift = async (tenant: Tenant, member: Member, label: string) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name: `Caja ${label}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const shopOf = async (tenant: Tenant, label: string): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    return {
      cash: (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id,
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
      shiftId: await openShift(tenant, tenant.owner, label),
    };
  };

  const product = (name: string, currentStock: number, tenant: Tenant = alpha) =>
    db.product.create({
      data: { organizationId: tenant.organization.id, name, costPrice: 1_000, salePrice: 3_000, currentStock },
      select: { id: true, name: true },
    });

  const saleOfUnits = (shop: Shop, lines: { id: string; quantity: number }[], overrides: Record<string, unknown> = {}) => ({
    sellerId: shop.seller,
    status: 'PAID',
    items: lines.map((line) => ({ productId: line.id, quantity: line.quantity })),
    payments: [{ paymentMethodId: shop.cash, amount: lines.reduce((sum, line) => sum + line.quantity * 3_000, 0) }],
    ...overrides,
  });

  const sell = async (member: Member, body: object, key: string = randomUUID()) => {
    const res = await request(app)
      .post(SALES)
      .set('cookie', await as(member))
      .set('idempotency-key', key)
      .send(body);
    assertMatchesContract(contract, res, 'post', SALES);
    return res;
  };

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;

  const movementsOf = (saleId: string) =>
    db.stockMovement.findMany({
      where: { reference: saleId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { productId: true, type: true, quantity: true, previousStock: true, newStock: true, reason: true, userId: true },
    });

  const salesOf = (shiftId: string) => db.sale.count({ where: { shiftId } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-popup');
    beta = await fixtures.createTenant('beta-popup');
    alphaShop = await shopOf(alpha, 'alfa-popup');
    betaShop = await shopOf(beta, 'beta-popup');
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('sin la aprobación explícita responde 409 con lo que falta y no registra nada', async () => {
    const panela = await product('Panela sin aprobar', 2);
    const sales = await salesOf(alphaShop.shiftId);

    for (const approval of [{}, { approveWithoutStock: false }]) {
      const res = await sell(alpha.owner, saleOfUnits(alphaShop, [{ id: panela.id, quantity: 3 }], approval));

      expect(res.status).toBe(409);
      expect(res.body.shortages).toEqual([
        { productId: panela.id, productName: 'Panela sin aprobar', requested: 3, available: 2 },
      ]);
    }
    expect(await stockOf(panela.id)).toBe(2);
    expect(await salesOf(alphaShop.shiftId)).toBe(sales);
  });

  it('la propia a crédito sin cliente se rechaza (422) y no mueve stock', async () => {
    const harina = await product('Harina fiada', 1);

    const res = await sell(
      alpha.owner,
      saleOfUnits(alphaShop, [{ id: harina.id, quantity: 3 }], {
        status: 'CREDIT',
        dueDate: '2027-01-15',
        payments: [],
        approveWithoutStock: true,
      }),
    );

    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('La venta a crédito necesita un cliente: escoge a quién se le vende');
    expect(await stockOf(harina.id)).toBe(1);
  });

  it('con la aprobación registra la venta, la entrada solo por lo que falta y la marca Aprobada sin stock', async () => {
    const panela = await product('Panela aprobada', 2);
    const arroz = await product('Arroz que alcanza', 10);

    const res = await sell(
      alpha.owner,
      saleOfUnits(
        alphaShop,
        [
          { id: panela.id, quantity: 3 },
          { id: arroz.id, quantity: 1 },
        ],
        { approveWithoutStock: true },
      ),
    );

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'PAID',
      total: 12_000,
      balance: 0,
      approvedWithoutStock: true,
      createdBy: { id: alpha.owner.id },
      shiftId: alphaShop.shiftId,
    });
    expect(await stockOf(panela.id)).toBe(0);
    expect(await stockOf(arroz.id)).toBe(9);
    expect((await movementsOf(res.body.id)).filter((movement) => movement.type === 'IN')).toEqual([
      {
        productId: panela.id,
        type: 'IN',
        quantity: 1,
        previousStock: 2,
        newStock: 3,
        reason: ENTRY_REASON,
        userId: alpha.owner.id,
      },
    ]);
  });

  it('la auditoría y las ventas pendientes dicen quién la pidió, quién la aprobó y cuándo', async () => {
    const sal = await product('Sal auditada', 0);

    const res = await sell(alpha.owner, saleOfUnits(alphaShop, [{ id: sal.id, quantity: 4 }], { approveWithoutStock: true }));
    expect(res.status).toBe(201);

    const list = await request(app).get('/api/v1/pending-sales?status=APPROVED').set('cookie', await as(alpha.owner));
    const record = (list.body.data as { id: string; saleId: string }[]).find((item) => item.saleId === res.body.id);
    expect(record).toMatchObject({
      status: 'APPROVED',
      requestedBy: { id: alpha.owner.id },
      resolvedBy: { id: alpha.owner.id },
      resolvedAt: expect.any(String),
      total: 12_000,
      items: [{ productId: sal.id, quantity: 4 }],
      payments: [{ amount: 12_000 }],
    });
    const audit = await db.auditLog.findMany({ where: { targetId: record?.id ?? '' } });
    expect(audit).toMatchObject([
      {
        metadata: { event: 'sale.approval_approved', channel: 'APP' },
        actorUserId: alpha.owner.id,
        newValues: { saleId: res.body.id, saleNumber: res.body.saleNumber, entries: [{ productId: sal.id, quantity: 4 }] },
      },
    ]);
  });

  it('si el stock ya alcanza, la aprobación registra una venta normal: sin entrada ni marca', async () => {
    const cafe = await product('Café que alcanza', 8);

    const res = await sell(alpha.owner, saleOfUnits(alphaShop, [{ id: cafe.id, quantity: 3 }], { approveWithoutStock: true }));

    expect(res.status).toBe(201);
    expect(res.body.approvedWithoutStock).toBe(false);
    expect(await stockOf(cafe.id)).toBe(5);
    expect(await movementsOf(res.body.id)).toMatchObject([{ type: 'OUT', quantity: 3 }]);
  });

  it('reintentar la aprobación con la misma clave no crea dos ventas ni dos entradas', async () => {
    const azucar = await product('Azúcar reintento', 1);
    const body = saleOfUnits(alphaShop, [{ id: azucar.id, quantity: 3 }], { approveWithoutStock: true });
    const key = randomUUID();

    const first = await sell(alpha.owner, body, key);
    const second = await sell(alpha.owner, body, key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await movementsOf(first.body.id)).toHaveLength(2);
    expect(await stockOf(azucar.id)).toBe(0);
  });

  it('un administrador no puede aprobar su propia venta sin stock (403)', async () => {
    const cashier = await fixtures.createUser('alfa-popup-admin');
    await db.membership.create({
      data: { userId: cashier.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const shiftId = await openShift(alpha, cashier, 'alfa-popup-admin');
    const aceite = await product('Aceite del administrador', 0);

    const res = await sell(cashier, saleOfUnits(alphaShop, [{ id: aceite.id, quantity: 1 }], { approveWithoutStock: true }));

    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo el propietario aprueba una venta sin stock');
    expect(await salesOf(shiftId)).toBe(0);
    expect(await stockOf(aceite.id)).toBe(0);
  });

  it('el propietario de otra organización no vende ni aprueba productos de esta', async () => {
    const ajeno = await product('Producto de alfa', 0);
    const sales = await salesOf(betaShop.shiftId);

    const res = await sell(beta.owner, saleOfUnits(betaShop, [{ id: ajeno.id, quantity: 2 }], { approveWithoutStock: true }));

    expect(res.status).toBe(422);
    expect(await salesOf(betaShop.shiftId)).toBe(sales);
    expect(await stockOf(ajeno.id)).toBe(0);
    expect(await db.stockMovement.count({ where: { productId: ajeno.id } })).toBe(0);
  });
});
