import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';
const CANCEL = `${SALES}/{id}/cancel`;

/** What a tenant sells with. */
interface Shop {
  productId: string;
  cash: string;
  transfer: string;
  seller: string;
}

describe('ventas: anular', { timeout: 30_000 }, () => {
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

  const write = async (member: Member, path: string, body: object, key: string = randomUUID()) =>
    request(app)
      .post(path)
      .set('cookie', await as(member))
      .set('idempotency-key', key)
      .send(body);

  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    return {
      productId: (
        await db.product.create({
          data: { organizationId, name: 'Arroz', costPrice: 500, salePrice: 1_000, currentStock: 10_000 },
        })
      ).id,
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
    };
  };

  const openShift = async (tenant: Tenant, member: Member, base = 100_000) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name: `Caja ${randomUUID()}` },
    });
    const res = await write(member, '/api/v1/shifts', { cashRegisterId: caja.id, base });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  /** A new person of `tenant` with its own open shift, in its own caja. */
  const withShift = async (tenant: Tenant, role: 'ADMIN' | 'OWNER' = 'ADMIN', base = 100_000) => {
    const member = await fixtures.createUser(`anula-${randomUUID().slice(0, 8)}`);
    await db.membership.create({
      data: {
        userId: member.id,
        organizationId: tenant.organization.id,
        role,
        defaultStoreId: role === 'ADMIN' ? tenant.store.id : null,
      },
    });
    return { member, shiftId: await openShift(tenant, member, base) };
  };

  const count = async (member: Member, shiftId: string, countedCash: number) => {
    const res = await write(member, `/api/v1/shifts/${shiftId}/count`, { countedCash });
    if (res.status !== 200) throw new Error(`count ${res.status}: ${res.text}`);
    return res.body.count as { expectedCash: number };
  };

  /** The efectivo esperado, which the blind count only tells after counting. */
  const expectedCashOf = async (member: Member, shiftId: string) => (await count(member, shiftId, 0)).expectedCash;

  const close = async (member: Member, shiftId: string, countedCash: number) => {
    await count(member, shiftId, countedCash);
    const res = await write(member, `/api/v1/shifts/${shiftId}/close`, { note: 'prueba' });
    if (res.status !== 200) throw new Error(`close ${res.status}: ${res.text}`);
  };

  /** A paid sale of `cash` + `transfer` pesos, in units of 1,000. */
  const sell = async (member: Member, shop: Shop, cash: number, transfer = 0) => {
    const res = await write(member, SALES, {
      sellerId: shop.seller,
      status: 'PAID',
      items: [{ productId: shop.productId, quantity: (cash + transfer) / 1_000 }],
      payments: [
        ...(cash ? [{ paymentMethodId: shop.cash, amount: cash }] : []),
        ...(transfer ? [{ paymentMethodId: shop.transfer, amount: transfer }] : []),
      ],
    });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body as { id: string; saleNumber: string };
  };

  /** A venta a crédito of `total` pesos with nothing paid yet. */
  const sellOnCredit = async (member: Member, shop: Shop, total: number) => {
    const res = await write(member, SALES, {
      sellerId: shop.seller,
      status: 'CREDIT',
      dueDate: '2027-01-15',
      items: [{ productId: shop.productId, quantity: total / 1_000 }],
      payments: [],
    });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body as { id: string };
  };

  /** An abono collected in `shiftId`, written as it is stored: its endpoint is #323. */
  const abono = async (saleId: string, shiftId: string, paymentMethodId: string, amount: number) => {
    await db.salePayment.create({ data: { saleId, shiftId, paymentMethodId, amount } });
  };

  const detail = async (member: Member, saleId: string) => {
    const res = await request(app).get(`${SALES}/${saleId}`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', `${SALES}/{id}`);
    return res.body as { cashInClosedShifts: number };
  };

  const cancel = async (member: Member, saleId: string, body: object = { reason: 'Error al cobrar' }, key?: string) => {
    const res = await write(member, `${SALES}/${saleId}/cancel`, body, key);
    assertMatchesContract(contract, res, 'post', CANCEL);
    return res;
  };

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;
  const statusOf = async (saleId: string) =>
    (await db.sale.findUniqueOrThrow({ where: { id: saleId }, select: { status: true } })).status;
  const refundsOf = async (saleId: string) =>
    (await db.cashMovement.findMany({ where: { saleId } })).map((m) => ({
      type: m.type,
      amount: m.amount.toNumber(),
      shiftId: m.shiftId,
    }));
  /** Nothing of an annulment that was refused stays. */
  const expectUntouched = async (saleId: string, stock: number, status: 'PAID' | 'PENDING' = 'PAID') => {
    expect(await statusOf(saleId)).toBe(status);
    expect(await stockOf(alphaShop.productId)).toBe(stock);
    expect(await refundsOf(saleId)).toEqual([]);
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-anula');
    beta = await fixtures.createTenant('beta-anula');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('el administrador anula una venta de su turno: vuelve el stock y el efectivo deja de contar', async () => {
    const { member, shiftId } = await withShift(alpha);
    const stock = await stockOf(alphaShop.productId);
    await sell(member, alphaShop, 2_000);
    const sale = await sell(member, alphaShop, 10_000, 4_000);

    const res = await cancel(member, sale.id, { reason: '  Cobré el producto que no era  ' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: sale.id,
      status: 'CANCELLED',
      balance: 0,
      notes: expect.stringContaining('CANCELADO: Cobré el producto que no era'),
    });
    // Only the 2 units of the other sale stay out.
    expect(await stockOf(alphaShop.productId)).toBe(stock - 2);
    expect(await refundsOf(sale.id)).toEqual([]);
    const audit = await db.auditLog.findFirst({ where: { targetId: sale.id, actorUserId: member.id } });
    expect(audit?.newValues).toMatchObject({ status: 'CANCELLED', reason: 'Cobré el producto que no era' });
    // Base plus the other sale: the cash of the cancelled one is no longer expected.
    expect(await expectedCashOf(member, shiftId)).toBe(102_000);
  });

  it('el propietario anula una venta de un turno cerrado: el efectivo sale como devolución de su turno', async () => {
    const cashier = await withShift(alpha);
    const stock = await stockOf(alphaShop.productId);
    const sale = await sell(cashier.member, alphaShop, 10_000, 4_000);
    await close(cashier.member, cashier.shiftId, 110_000);
    const owner = await withShift(alpha, 'OWNER', 20_000);

    const res = await cancel(owner.member, sale.id);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
    expect(await stockOf(alphaShop.productId)).toBe(stock);
    // Only what was collected in cash is handed back.
    expect(await refundsOf(sale.id)).toEqual([{ type: 'REFUND', amount: 10_000, shiftId: owner.shiftId }]);
    // The base minus the devolución.
    expect(await expectedCashOf(owner.member, owner.shiftId)).toBe(10_000);
    // The closed shift does not change (ADR 0001).
    const closed = await db.cashShift.findUniqueOrThrow({ where: { id: cashier.shiftId } });
    expect(closed.expectedCash?.toNumber()).toBe(110_000);
  });

  it('el propietario sin turno abierto anula una venta de un turno abierto, sin devolución', async () => {
    expect(await db.cashShift.count({ where: { openedById: alpha.owner.id, status: { not: 'CLOSED' } } })).toBe(0);
    const cashier = await withShift(alpha);
    const sale = await sell(cashier.member, alphaShop, 3_000);

    const res = await cancel(alpha.owner, sale.id);

    expect(res.status).toBe(200);
    expect(await refundsOf(sale.id)).toEqual([]);
    expect(await expectedCashOf(cashier.member, cashier.shiftId)).toBe(100_000);
  });

  it('un campo desconocido responde 422 y la venta no se anula', async () => {
    const { member } = await withShift(alpha);
    const sale = await sell(member, alphaShop, 2_000);
    const stock = await stockOf(alphaShop.productId);

    const res = await cancel(member, sale.id, { reason: 'Error al cobrar', zzz: 1 });

    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    await expectUntouched(sale.id, stock);
  });

  describe('con abonos en efectivo', () => {
    /** A venta a crédito of one administrator and an abono of 3,000 collected by another. */
    const creditWithAbono = async () => {
      const seller = await withShift(alpha);
      const collector = await withShift(alpha);
      const sale = await sellOnCredit(seller.member, alphaShop, 5_000);
      await abono(sale.id, collector.shiftId, alphaShop.cash, 3_000);
      return { sale, seller, collector };
    };

    it('el de un turno cerrado sale como devolución del turno abierto del propietario', async () => {
      const { sale, collector } = await creditWithAbono();
      await close(collector.member, collector.shiftId, 103_000);
      const owner = await withShift(alpha, 'OWNER', 20_000);
      expect((await detail(owner.member, sale.id)).cashInClosedShifts).toBe(3_000);

      const res = await cancel(owner.member, sale.id);

      expect(res.status).toBe(200);
      expect(res.body.cashInClosedShifts).toBe(0);
      expect(await refundsOf(sale.id)).toEqual([{ type: 'REFUND', amount: 3_000, shiftId: owner.shiftId }]);
      expect(await expectedCashOf(owner.member, owner.shiftId)).toBe(17_000);
    });

    it('el de un turno ajeno abierto deja de contar en su efectivo esperado', async () => {
      const { sale, collector } = await creditWithAbono();
      expect((await detail(alpha.owner, sale.id)).cashInClosedShifts).toBe(0);

      const res = await cancel(alpha.owner, sale.id);

      expect(res.status).toBe(200);
      expect(await refundsOf(sale.id)).toEqual([]);
      expect(await expectedCashOf(collector.member, collector.shiftId)).toBe(100_000);
    });

    it.each(['ADMIN', 'OWNER'] as const)('el de un turno en cierre impide anular (409, %s)', async (role) => {
      const { sale, seller, collector } = await creditWithAbono();
      await count(collector.member, collector.shiftId, 103_000);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(role === 'ADMIN' ? seller.member : alpha.owner, sale.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      await expectUntouched(sale.id, stock, 'PENDING');
    });
  });

  describe('permisos del administrador', () => {
    it('no anula la venta de un turno ajeno (403)', async () => {
      const author = await withShift(alpha);
      const other = await withShift(alpha);
      const sale = await sell(author.member, alphaShop, 2_000);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(other.member, sale.id);

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo puedes anular ventas de tu turno abierto');
      await expectUntouched(sale.id, stock);
    });

    it('no anula una venta de su turno ya cerrado, aunque tenga otro abierto (403)', async () => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 2_000);
      await close(cashier.member, cashier.shiftId, 102_000);
      await openShift(alpha, cashier.member);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(cashier.member, sale.id);

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('No puedes anular una venta de un turno cerrado. Pídeselo al propietario');
      await expectUntouched(sale.id, stock);
    });

    it('no ve las ventas de otra tienda (404)', async () => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 2_000);
      const branch = await db.store.create({
        data: { organizationId: alpha.organization.id, name: `Sucursal ${randomUUID()}`, address: 'Calle 2', saleNumberPrefix: 'SUC' },
      });
      const outsider = await fixtures.createUser(`anula-otra-tienda-${randomUUID().slice(0, 8)}`);
      await db.membership.create({
        data: { userId: outsider.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: branch.id },
      });
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(outsider, sale.id);

      expect(res.status).toBe(404);
      await expectUntouched(sale.id, stock);
    });
  });

  describe('turno que hace falta o que estorba (409)', () => {
    it('sin turno abierto no puede devolver el efectivo de un turno cerrado', async () => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 2_000);
      await close(cashier.member, cashier.shiftId, 102_000);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(alpha.owner, sale.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Necesitas un turno abierto para registrar la devolución del efectivo');
      await expectUntouched(sale.id, stock);
    });

    it.each(['ADMIN', 'OWNER'] as const)('no anula si el turno del cobro está en cierre (%s)', async (role) => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 2_000);
      await count(cashier.member, cashier.shiftId, 102_000);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(role === 'ADMIN' ? cashier.member : alpha.owner, sale.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      await expectUntouched(sale.id, stock);
    });

    it.each(['ADMIN', 'OWNER'] as const)(
      'no anula una venta sin efectivo de un turno en cierre: cambiaría lo que se está contando (%s)',
      async (role) => {
        const cashier = await withShift(alpha);
        const sale = await sellOnCredit(cashier.member, alphaShop, 2_000);
        await count(cashier.member, cashier.shiftId, 100_000);
        const stock = await stockOf(alphaShop.productId);

        const res = await cancel(role === 'ADMIN' ? cashier.member : alpha.owner, sale.id);

        expect(res.status).toBe(409);
        expect(res.body.detail).toBe('Este turno está en cierre');
        await expectUntouched(sale.id, stock, 'PENDING');
      },
    );

    it('no anula si un cobro que no fue en efectivo entró en un turno en cierre', async () => {
      const cashier = await withShift(alpha);
      const collector = await withShift(alpha);
      const sale = await sellOnCredit(cashier.member, alphaShop, 2_000);
      await abono(sale.id, collector.shiftId, alphaShop.transfer, 1_000);
      await count(collector.member, collector.shiftId, 100_000);

      const res = await cancel(alpha.owner, sale.id);

      expect(res.status).toBe(409);
      expect(await statusOf(sale.id)).toBe('PENDING');
    });

    it('no anula si el turno donde saldría la devolución está en cierre', async () => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 2_000);
      await close(cashier.member, cashier.shiftId, 102_000);
      const owner = await withShift(alpha, 'OWNER');
      await count(owner.member, owner.shiftId, 100_000);
      const stock = await stockOf(alphaShop.productId);

      const res = await cancel(owner.member, sale.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      await expectUntouched(sale.id, stock);
    });
  });

  describe('idempotencia (ADR 0003)', () => {
    it('reintentar con la misma clave devuelve lo mismo y no devuelve el dinero dos veces', async () => {
      const cashier = await withShift(alpha);
      const sale = await sell(cashier.member, alphaShop, 5_000);
      await close(cashier.member, cashier.shiftId, 105_000);
      const owner = await withShift(alpha, 'OWNER');
      const stock = await stockOf(alphaShop.productId);
      const key = randomUUID();

      const [first, second] = await Promise.all([
        cancel(owner.member, sale.id, undefined, key),
        cancel(owner.member, sale.id, undefined, key),
      ]);
      const third = await cancel(owner.member, sale.id, undefined, key);

      expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
      expect(third.body).toEqual(first.body);
      expect(await stockOf(alphaShop.productId)).toBe(stock + 5);
      expect(await refundsOf(sale.id)).toHaveLength(1);
    });

    it('la misma clave con otro motivo o en otra venta es 422', async () => {
      const { member } = await withShift(alpha);
      const sale = await sell(member, alphaShop, 1_000);
      const other = await sell(member, alphaShop, 1_000);
      const key = randomUUID();
      expect((await cancel(member, sale.id, { reason: 'Uno' }, key)).status).toBe(200);

      expect((await cancel(member, sale.id, { reason: 'Dos' }, key)).status).toBe(422);
      expect((await cancel(member, other.id, { reason: 'Uno' }, key)).status).toBe(422);
      expect(await statusOf(other.id)).toBe('PAID');
    });

    it('sin Idempotency-Key es 422', async () => {
      const { member } = await withShift(alpha);
      const sale = await sell(member, alphaShop, 1_000);

      const res = await request(app)
        .post(`${SALES}/${sale.id}/cancel`)
        .set('cookie', await as(member))
        .send({ reason: 'Sin clave' });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([{ field: 'Idempotency-Key', message: expect.any(String) }]);
      expect(await statusOf(sale.id)).toBe('PAID');
    });
  });

  it('una venta ya anulada no se anula otra vez (409)', async () => {
    const { member } = await withShift(alpha);
    const sale = await sell(member, alphaShop, 1_000);
    expect((await cancel(member, sale.id)).status).toBe(200);
    const stock = await stockOf(alphaShop.productId);

    const res = await cancel(member, sale.id);

    expect(res.status).toBe(409);
    expect(res.body.detail).toBe('La venta ya está anulada');
    expect(await stockOf(alphaShop.productId)).toBe(stock);
  });

  it.each([[{}], [{ reason: '   ' }], [{ reason: 'x'.repeat(501) }]])('exige un motivo de hasta 500 letras (422): %j', async (body) => {
    const { member } = await withShift(alpha);
    const sale = await sell(member, alphaShop, 1_000);

    const res = await cancel(member, sale.id, body);

    expect(res.status).toBe(422);
    expect(await statusOf(sale.id)).toBe('PAID');
  });

  it('sin sesión es 401', async () => {
    const res = await request(app)
      .post(`${SALES}/${randomUUID()}/cancel`)
      .set('idempotency-key', randomUUID())
      .send({ reason: 'Anónimo' });
    assertMatchesContract(contract, res, 'post', CANCEL);
    expect(res.status).toBe(401);
  });

  it('nadie anula una venta de otra organización (404)', async () => {
    const theirs = await withShift(beta);
    const sale = await sell(theirs.member, betaShop, 2_000);
    const ours = await withShift(alpha);

    for (const member of [ours.member, alpha.owner]) {
      expect((await cancel(member, sale.id)).status).toBe(404);
    }

    expect(await statusOf(sale.id)).toBe('PAID');
    // And in its own organization it is cancelled as any other.
    expect((await cancel(beta.owner, sale.id)).status).toBe(200);
  });
});
