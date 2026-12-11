import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const PENDING = '/api/v1/pending-sales';
const COUNT = '/api/v1/shifts/{id}/count';
const CLOSE = '/api/v1/shifts/{id}/close';
const FORCE = '/api/v1/shifts/{id}/force-close';
const REASON = 'Turno cerrado sin aprobación';

/** What a tenant sells with: a product with 2 units, cash and a seller. */
interface Shop {
  scarce: string;
  cash: string;
  seller: string;
}

describe('cierre de turno: cancela las ventas pendientes de aprobación', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaShop: Shop;
  let betaShop: Shop;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();
  let people = 0;

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    return {
      scarce: (
        await db.product.create({
          data: { organizationId, name: 'Panela', costPrice: 1_000, salePrice: 3_000, currentStock: 2 },
        })
      ).id,
      cash: (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id,
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
    };
  };

  const write = async (path: string, member: Member, id: string, body: object, key: string = randomUUID()) => {
    const res = await request(app)
      .post(path.replace('{id}', id))
      .set('cookie', await as(member))
      .set('idempotency-key', key)
      .send(body);
    assertMatchesContract(contract, res, 'post', path);
    return res;
  };

  /** A new administrator of `tenant` with its own open shift of base 100.000. */
  const cashierWithShift = async (tenant: Tenant) => {
    const label = `cierra-${++people}`;
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: tenant.store.id },
    });
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name: `Caja ${label}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(cashier))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    expect(res.status).toBe(201);
    return { cashier, shiftId: res.body.id as string };
  };

  /** Sends a sale of 3 Panela, with 2 in stock, for approval and returns its id. */
  const sendForApproval = async (member: Member, shop: Shop) => {
    const res = await request(app)
      .post(PENDING)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: shop.seller,
        status: 'PAID',
        items: [{ productId: shop.scarce, quantity: 3 }],
        payments: [{ paymentMethodId: shop.cash, amount: 9_000 }],
      });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };

  const detail = async (member: Member, id: string) =>
    (await request(app).get(`${PENDING}/${id}`).set('cookie', await as(member))).body;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-cierre-pendiente');
    beta = await fixtures.createTenant('beta-cierre-pendiente');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('al cerrar el turno sus pendientes quedan canceladas con el motivo fijo y la respuesta dice cuántas', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha);
    const first = await sendForApproval(cashier, alphaShop);
    const second = await sendForApproval(cashier, alphaShop);
    expect((await write(COUNT, cashier, shiftId, { countedCash: 100_000 })).status).toBe(200);
    // El conteo todavía no cierra el turno.
    expect(await detail(cashier, first)).toMatchObject({ status: 'PENDING' });

    const res = await write(CLOSE, cashier, shiftId, {});

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CLOSED', cancelledPendingSales: 2 });
    for (const id of [first, second]) {
      expect(await detail(cashier, id)).toMatchObject({
        status: 'CANCELLED',
        reason: REASON,
        resolvedBy: { id: cashier.id },
        resolvedAt: expect.any(String),
        saleId: null,
      });
    }
  });

  it('el cierre forzado también las cancela, a nombre del propietario y con auditoría', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha);
    const id = await sendForApproval(cashier, alphaShop);

    const res = await write(FORCE, alpha.owner, shiftId, { countedCash: 100_000 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CLOSED', cancelledPendingSales: 1 });
    expect(await detail(cashier, id)).toMatchObject({
      status: 'CANCELLED',
      reason: REASON,
      resolvedBy: { id: alpha.owner.id },
    });
    expect(await db.auditLog.findMany({ where: { targetId: id, actorUserId: alpha.owner.id } })).toEqual([
      expect.objectContaining({
        metadata: { event: 'sale.approval_cancelled', channel: 'APP' },
        newValues: { status: 'CANCELLED', reason: REASON },
      }),
    ]);
  });

  it('una cancelada por el cierre ya no se puede retirar', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha);
    const id = await sendForApproval(cashier, alphaShop);
    await write(FORCE, alpha.owner, shiftId, { countedCash: 100_000 });

    const res = await write(`${PENDING}/{id}/withdraw`, cashier, id, {});

    expect(res.status).toBe(409);
    expect(res.body.detail).toBe('Esta venta ya está cancelada');
    expect(await detail(cashier, id)).toMatchObject({ reason: REASON });
  });

  it('solo cancela las pendientes de ese turno: ni las retiradas, ni otro turno, ni otra organización', async () => {
    const closing = await cashierWithShift(alpha);
    const neighbour = await cashierWithShift(alpha);
    const foreign = await cashierWithShift(beta);
    const withdrawn = await sendForApproval(closing.cashier, alphaShop);
    await write(`${PENDING}/{id}/withdraw`, closing.cashier, withdrawn, {});
    const waiting = await sendForApproval(neighbour.cashier, alphaShop);
    const other = await sendForApproval(foreign.cashier, betaShop);

    const res = await write(FORCE, alpha.owner, closing.shiftId, { countedCash: 100_000 });

    expect(res.body.cancelledPendingSales).toBe(0);
    expect(await detail(closing.cashier, withdrawn)).toMatchObject({ reason: 'Retirada por quien la pidió' });
    expect(await detail(neighbour.cashier, waiting)).toMatchObject({ status: 'PENDING' });
    expect(await detail(foreign.cashier, other)).toMatchObject({ status: 'PENDING' });
  });

  it('un cierre que falla no cancela nada', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha);
    const id = await sendForApproval(cashier, alphaShop);

    // Descuadre sin nota: se rechaza entero.
    const res = await write(FORCE, alpha.owner, shiftId, { countedCash: 90_000 });

    expect(res.status).toBe(422);
    expect(await detail(cashier, id)).toMatchObject({ status: 'PENDING' });
  });

  it('repetir el cierre con la misma clave responde cuántas canceló la primera vez', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha);
    await sendForApproval(cashier, alphaShop);
    await write(COUNT, cashier, shiftId, { countedCash: 100_000 });
    const key = randomUUID();
    await write(CLOSE, cashier, shiftId, {}, key);

    const replay = await write(CLOSE, cashier, shiftId, {}, key);

    expect(replay.status).toBe(200);
    expect(replay.body.cancelledPendingSales).toBe(1);
  });
});
