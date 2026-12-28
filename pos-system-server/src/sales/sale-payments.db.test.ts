import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const PAYMENTS = '/api/v1/sales/{id}/payments';
const PAYMENT = '/api/v1/sales/{id}/payments/{paymentId}';

interface Shop {
  product: string;
  cash: string;
  transfer: string;
  credit: string;
  seller: string;
  customer: string;
}

describe('ventas: abonos', { timeout: 20_000 }, () => {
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

  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    return {
      product: (
        await db.product.create({
          data: { organizationId, name: 'Arroz', costPrice: 1_000, salePrice: 2_500, currentStock: 1_000 },
        })
      ).id,
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
      customer: (await db.customer.create({ data: { organizationId, firstName: 'Clara', lastName: 'Gil' } })).id,
    };
  };

  const openShift = async (tenant: Tenant, member: Member, label: string, storeId = tenant.store.id) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId, name: `Caja ${label} ${randomUUID().slice(0, 8)}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const cashierWithShift = async (tenant: Tenant, label: string, storeId = tenant.store.id) => {
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: storeId },
    });
    return { cashier, shiftId: await openShift(tenant, cashier, label, storeId) };
  };

  const sellOnCredit = async (
    member: Member,
    shop: Shop,
    { quantity = 4, initial = 0, dueDate = '2999-01-15', customerId }: {
      quantity?: number;
      initial?: number;
      dueDate?: string;
      customerId?: string;
    } = {},
  ) => {
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: shop.seller,
        customerId: customerId ?? shop.customer,
        status: 'CREDIT',
        dueDate,
        items: [{ productId: shop.product, quantity }],
        payments: initial > 0 ? [{ paymentMethodId: shop.cash, amount: initial }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const pay = async (member: Member, saleId: string, body: unknown, key: string | null = randomUUID()) => {
    const req = request(app).post(`/api/v1/sales/${saleId}/payments`).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body as object);
    assertMatchesContract(contract, res, 'post', PAYMENTS);
    return res;
  };

  const change = async (
    method: 'patch' | 'delete',
    member: Member,
    saleId: string,
    paymentId: string,
    body?: object,
    key: string | null = randomUUID(),
  ) => {
    const req = request(app)[method](`/api/v1/sales/${saleId}/payments/${paymentId}`).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await (body ? req.send(body) : req);
    assertMatchesContract(contract, res, method, PAYMENT);
    return res;
  };
  const edit = (member: Member, saleId: string, paymentId: string, body: object, key?: string | null) =>
    change('patch', member, saleId, paymentId, body, key);
  const remove = (member: Member, saleId: string, paymentId: string, key?: string | null) =>
    change('delete', member, saleId, paymentId, undefined, key);

  const saleWithAbono = async (label: string, amount = 4_000) => {
    const { cashier, shiftId } = await cashierWithShift(alpha, label);
    const saleId = await sellOnCredit(cashier, alphaShop);
    const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return { cashier, shiftId, saleId, paymentId: res.body.payments[0].id as string };
  };

  const saleOf = async (member: Member, id: string) =>
    (await request(app).get(`/api/v1/sales/${id}`).set('cookie', await as(member))).body;

  const expectedCashOf = async (member: Member, shiftId: string) => {
    const res = await request(app)
      .post(`/api/v1/shifts/${shiftId}/count`)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ countedCash: 0 });
    if (res.status !== 200) throw new Error(`count ${res.status}: ${res.text}`);
    return res.body.count.expectedCash as number;
  };

  const paymentsOf = (saleId: string) => db.salePayment.count({ where: { saleId, isDeleted: false } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-abonos');
    beta = await fixtures.createTenant('beta-abonos');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('ventas viejas sin cliente', () => {
    it('siguen recibiendo abonos y bajan su saldo', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abona-vieja');
      const saleId = await sellOnCredit(cashier, alphaShop);
      await db.sale.update({ where: { id: saleId }, data: { customerId: null } });

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 3_000 });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ id: saleId, customer: null, status: 'CREDIT', paid: 3_000, balance: 7_000 });
    });
  });

  describe('registrar', () => {
    it('el administrador abona a una venta a crédito de su tienda y baja el saldo por cobrar', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-abona');
      const saleId = await sellOnCredit(cashier, alphaShop);

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.transfer, amount: 4_000, reference: 'TRF-9' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ id: saleId, status: 'CREDIT', total: 10_000, paid: 4_000, balance: 6_000 });
      expect(res.body.payments).toEqual([
        expect.objectContaining({
          amount: 4_000,
          reference: 'TRF-9',
          shiftId,
          paymentMethod: expect.objectContaining({ type: 'TRANSFER' }),
        }),
      ]);
    });

    it('cuenta en el efectivo esperado del turno de quien lo registra, no en el de la venta', async () => {
      const seller = await cashierWithShift(alpha, 'alfa-abono-vende');
      const collector = await cashierWithShift(alpha, 'alfa-abono-cobra');
      const saleId = await sellOnCredit(seller.cashier, alphaShop, { initial: 1_000 });

      const res = await pay(collector.cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 3_000 });

      expect(res.status).toBe(201);
      expect(res.body.shiftId).toBe(seller.shiftId);
      expect(await expectedCashOf(seller.cashier, seller.shiftId)).toBe(101_000);
      expect(await expectedCashOf(collector.cashier, collector.shiftId)).toBe(103_000);
    });

    it('al completar el saldo la venta queda pagada y ya no admite más abonos', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-completa');
      const saleId = await sellOnCredit(cashier, alphaShop, { initial: 2_500 });

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 7_500 });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'PAID', paid: 10_000, balance: 0, overdue: false });
      const more = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1 });
      expect(more.status).toBe(422);
    });

    it('el propietario abona una venta de cualquier tienda en su propio turno', async () => {
      const north = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
      });
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-norte', north.id);
      const saleId = await sellOnCredit(cashier, alphaShop);
      const ownerShift = await openShift(alpha, alpha.owner, 'propietario');

      const res = await pay(alpha.owner, saleId, { paymentMethodId: alphaShop.cash, amount: 500 });

      expect(res.status).toBe(201);
      expect(res.body.payments[0].shiftId).toBe(ownerShift);
    });

    it('rechaza un abono mayor que el saldo por cobrar (422) sin guardar nada', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-de-mas');
      const saleId = await sellOnCredit(cashier, alphaShop, { initial: 2_500 });

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 7_500.01 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El abono supera el saldo por cobrar de $ 7.500');
      expect(await paymentsOf(saleId)).toBe(1);
    });

    it('rechaza el medio de pago Crédito (422)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-credito');
      const saleId = await sellOnCredit(cashier, alphaShop);

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.credit, amount: 1_000 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El medio de pago Crédito ya no se usa: elige con qué pagó el cliente');
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('rechaza un medio de pago de otra organización (422)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-medio-ajeno');
      const saleId = await sellOnCredit(cashier, alphaShop);

      const res = await pay(cashier, saleId, { paymentMethodId: betaShop.cash, amount: 1_000 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('Método de pago no válido');
    });

    it('rechaza un abono a una venta anulada (422)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-anulada');
      const saleId = await sellOnCredit(cashier, alphaShop);
      await db.sale.update({ where: { id: saleId }, data: { status: 'CANCELLED', cancelledAt: new Date() } });

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('No se puede abonar a una venta anulada');
    });

    it('sin turno abierto es 409', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-con-turno');
      const saleId = await sellOnCredit(cashier, alphaShop);

      const res = await pay(alpha.admin, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Un abono en efectivo exige un turno abierto. Abre un turno para registrarlo');
      const transfer = await pay(alpha.admin, saleId, { paymentMethodId: alphaShop.transfer, amount: 1_000 });
      expect(transfer.status).toBe(409);
      expect(transfer.body.detail).toBe('No tienes un turno abierto. Abre un turno para registrar abonos');
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('con el turno en cierre es 409', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-abono-en-cierre');
      const saleId = await sellOnCredit(cashier, alphaShop);
      await expectedCashOf(cashier, shiftId);

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('el administrador con su turno en cierre no abona, aunque la venta sea de otro turno (409)', async () => {
      const seller = await cashierWithShift(alpha, 'alfa-vende-abierto');
      const collector = await cashierWithShift(alpha, 'alfa-cobra-en-cierre');
      const saleId = await sellOnCredit(seller.cashier, alphaShop);
      await expectedCashOf(collector.cashier, collector.shiftId);

      const res = await pay(collector.cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000 });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('el administrador no abona ventas de otra tienda (403)', async () => {
      const south = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Sur', address: 'Calle 3', saleNumberPrefix: 'S' },
      });
      const there = await cashierWithShift(alpha, 'alfa-abono-sur', south.id);
      const here = await cashierWithShift(alpha, 'alfa-abono-centro');
      const saleId = await sellOnCredit(there.cashier, alphaShop);

      const res = await pay(here.cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000 });

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo puedes gestionar los abonos de las ventas de tu tienda asignada');
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('otra organización no puede abonar la venta (404)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-aislada');
      const outsider = await cashierWithShift(beta, 'beta-abono-intruso');
      const saleId = await sellOnCredit(cashier, alphaShop);

      for (const member of [outsider.cashier, beta.owner]) {
        const res = await pay(member, saleId, { paymentMethodId: betaShop.cash, amount: 1_000 });
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Venta no encontrada');
      }
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app)
        .post(`/api/v1/sales/${randomUUID()}/payments`)
        .set('idempotency-key', randomUUID())
        .send({ paymentMethodId: alphaShop.cash, amount: 1 });

      assertMatchesContract(contract, res, 'post', PAYMENTS);
      expect(res.status).toBe(401);
    });

    it.each([
      [{ amount: 0 }, 'amount'],
      [{ amount: -1 }, 'amount'],
      [{ amount: '100' }, 'amount'],
      [{ paymentMethodId: 'x' }, 'paymentMethodId'],
    ])('valida la petición (422): %o', async (override, field) => {
      const res = await pay(alpha.owner, randomUUID(), { paymentMethodId: alphaShop.cash, amount: 1, ...override });
      expect(res.status).toBe(422);
      expect(res.body.errors.map((error: { field: string }) => error.field)).toEqual([field]);
    });

    it('un monto que redondea a cero es 422', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abono-redondeo');
      const saleId = await sellOnCredit(cashier, alphaShop);

      const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 0.001 });

      expect(res.status).toBe(422);
      expect(await paymentsOf(saleId)).toBe(0);
    });

    it('dos abonos a la vez no cobran más que el saldo', async () => {
      const first = await cashierWithShift(alpha, 'alfa-abono-carrera-1');
      const second = await cashierWithShift(alpha, 'alfa-abono-carrera-2');
      const saleId = await sellOnCredit(first.cashier, alphaShop);

      const body = { paymentMethodId: alphaShop.cash, amount: 6_000 };
      const results = await Promise.all([pay(first.cashier, saleId, body), pay(second.cashier, saleId, body)]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect(await saleOf(first.cashier, saleId)).toMatchObject({ paid: 6_000, balance: 4_000 });
    });

    describe('idempotencia', () => {
      it('la misma clave y el mismo cuerpo registran un solo abono y repiten la respuesta', async () => {
        const { cashier } = await cashierWithShift(alpha, 'alfa-abono-reintento');
        const saleId = await sellOnCredit(cashier, alphaShop);
        const key = randomUUID();
        const body = { paymentMethodId: alphaShop.cash, amount: 10_000 };

        const first = await pay(cashier, saleId, body, key);
        const retry = await pay(cashier, saleId, body, key);

        expect(first.status).toBe(201);
        expect(retry.status).toBe(201);
        expect(retry.body).toEqual(first.body);
        expect(await paymentsOf(saleId)).toBe(1);
      });

      it('la misma clave con otro cuerpo, o en otra venta, es 422', async () => {
        const { cashier } = await cashierWithShift(alpha, 'alfa-abono-clave');
        const saleId = await sellOnCredit(cashier, alphaShop);
        const otherSale = await sellOnCredit(cashier, alphaShop);
        const key = randomUUID();
        const body = { paymentMethodId: alphaShop.cash, amount: 1_000 };
        await pay(cashier, saleId, body, key);

        expect((await pay(cashier, saleId, { ...body, amount: 2_000 }, key)).status).toBe(422);
        expect((await pay(cashier, otherSale, body, key)).status).toBe(422);
        expect(await paymentsOf(saleId)).toBe(1);
        expect(await paymentsOf(otherSale)).toBe(0);
      });

      it('sin Idempotency-Key es 422', async () => {
        const res = await pay(alpha.owner, randomUUID(), { paymentMethodId: alphaShop.cash, amount: 1 }, null);
        expect(res.status).toBe(422);
        expect(res.body.errors[0].field).toBe('Idempotency-Key');
      });
    });
  });

  it('un campo desconocido responde 422, al abonar y al corregir, y el abono queda igual', async () => {
    const { cashier, saleId, paymentId } = await saleWithAbono('alfa-campo-de-mas');

    const post = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 1_000, zzz: 1 });
    const patch = await edit(cashier, saleId, paymentId, { amount: 1_000, paymentMethodId: alphaShop.transfer });

    for (const res of [post, patch]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await paymentsOf(saleId)).toBe(1);
    expect((await db.salePayment.findUniqueOrThrow({ where: { id: paymentId } })).amount.toNumber()).toBe(4_000);
  });

  describe('editar y borrar', () => {
    it('corregir el monto cambia el saldo y el efectivo esperado; completarlo deja la venta pagada', async () => {
      const { cashier, shiftId, saleId, paymentId } = await saleWithAbono('alfa-edita');

      const less = await edit(cashier, saleId, paymentId, { amount: 3_000, reference: 'corregido' });

      expect(less.status).toBe(200);
      expect(less.body).toMatchObject({ status: 'CREDIT', paid: 3_000, balance: 7_000 });
      expect(less.body.payments).toEqual([expect.objectContaining({ id: paymentId, amount: 3_000, reference: 'corregido' })]);
      const all = await edit(cashier, saleId, paymentId, { amount: 10_000 });
      expect(all.body).toMatchObject({ status: 'PAID', balance: 0 });
      expect(all.body.payments[0].reference).toBe('corregido');
      const back = await edit(cashier, saleId, paymentId, { amount: 2_000 });
      expect(back.body).toMatchObject({ status: 'CREDIT', balance: 8_000 });
      expect(await expectedCashOf(cashier, shiftId)).toBe(102_000);
    });

    it('corrige también las notas y la fecha del abono, como en la web', async () => {
      const { cashier, saleId, paymentId } = await saleWithAbono('alfa-edita-fecha');

      const res = await edit(cashier, saleId, paymentId, {
        notes: 'Pagó en la tarde',
        paymentDate: '2026-12-01T15:30:00-05:00',
      });

      expect(res.status).toBe(200);
      expect(res.body.payments).toEqual([
        expect.objectContaining({ id: paymentId, notes: 'Pagó en la tarde', paymentDate: '2026-12-01T20:30:00.000Z' }),
      ]);
      expect((await edit(cashier, saleId, paymentId, { paymentDate: '01/12/2026' })).status).toBe(422);
    });

    it('borrar un abono vuelve a dejar el saldo por cobrar y lo saca del efectivo esperado', async () => {
      const { cashier, shiftId, saleId, paymentId } = await saleWithAbono('alfa-borra', 10_000);

      const res = await remove(cashier, saleId, paymentId);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'CREDIT', paid: 0, balance: 10_000, payments: [] });
      expect(await expectedCashOf(cashier, shiftId)).toBe(100_000);
      expect((await remove(cashier, saleId, paymentId)).status).toBe(404);
    });

    it('no deja saldo en una venta sin fecha de vencimiento: para deshacerla se anula (422)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-nacio-pagada');
      const sold = await request(app)
        .post('/api/v1/sales')
        .set('cookie', await as(cashier))
        .set('idempotency-key', randomUUID())
        .send({
          sellerId: alphaShop.seller,
          status: 'PAID',
          items: [{ productId: alphaShop.product, quantity: 4 }],
          payments: [{ paymentMethodId: alphaShop.cash, amount: 10_000 }],
        });
      expect(sold.status).toBe(201);
      const { id: saleId, payments } = sold.body;

      for (const res of [
        await remove(cashier, saleId, payments[0].id),
        await edit(cashier, saleId, payments[0].id, { amount: 9_000 }),
      ]) {
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe(
          'La venta no tiene fecha de vencimiento y quedaría con saldo por cobrar. Para deshacerla, anúlala',
        );
      }
      expect(await saleOf(cashier, saleId)).toMatchObject({ status: 'PAID', paid: 10_000, balance: 0 });
    });

    it('rechaza subir el abono por encima del saldo (422)', async () => {
      const { cashier, saleId, paymentId } = await saleWithAbono('alfa-edita-de-mas');

      const res = await edit(cashier, saleId, paymentId, { amount: 10_000.01 });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El abono supera el saldo por cobrar de $ 10.000');
      expect(await saleOf(cashier, saleId)).toMatchObject({ paid: 4_000 });
    });

    it('la venta dice las notas de cada abono, el estado de su turno y por qué no se puede tocar', async () => {
      const { cashier, shiftId, saleId, paymentId } = await saleWithAbono('alfa-bloqueo');
      const other = await cashierWithShift(alpha, 'alfa-bloqueo-otro');
      await edit(cashier, saleId, paymentId, { notes: 'en dos billetes' });

      const own = (await saleOf(cashier, saleId)).payments[0];
      expect(own).toMatchObject({ notes: 'en dos billetes', shiftStatus: 'OPEN', lockReason: null });
      expect((await saleOf(other.cashier, saleId)).payments[0].lockReason).toBe(
        'Solo puedes modificar los abonos de tu propio turno abierto.',
      );
      expect((await saleOf(alpha.owner, saleId)).payments[0].lockReason).toBeNull();

      await expectedCashOf(cashier, shiftId);
      expect((await saleOf(alpha.owner, saleId)).payments[0]).toMatchObject({
        shiftStatus: 'CLOSING',
        lockReason: 'Este turno está en cierre: sus abonos ya no se pueden modificar.',
      });

      await request(app)
        .post(`/api/v1/shifts/${shiftId}/close`)
        .set('cookie', await as(cashier))
        .set('idempotency-key', randomUUID())
        .send({ note: 'descuadre de prueba' });
      expect((await saleOf(cashier, saleId)).payments[0]).toMatchObject({
        shiftStatus: 'CLOSED',
        lockReason:
          'Este abono es de un turno cerrado y no se puede modificar. Registra la corrección en tu turno abierto.',
      });
    });

    it('el administrador solo toca los de su propio turno; el propietario, los de cualquier turno abierto', async () => {
      const { saleId, paymentId } = await saleWithAbono('alfa-turno-propio');
      const other = await cashierWithShift(alpha, 'alfa-turno-ajeno');

      for (const res of [
        await edit(other.cashier, saleId, paymentId, { amount: 1 }),
        await remove(other.cashier, saleId, paymentId),
      ]) {
        expect(res.status).toBe(403);
        expect(res.body.detail).toBe('Solo puedes modificar los abonos de tu propio turno abierto');
      }
      expect((await edit(alpha.owner, saleId, paymentId, { amount: 2_000 })).status).toBe(200);
      expect((await remove(alpha.owner, saleId, paymentId)).status).toBe(200);
    });

    it('el administrador no toca abonos de ventas de otra tienda (403)', async () => {
      const { saleId, paymentId } = await saleWithAbono('alfa-otra-tienda');
      const west = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Occidente', address: 'Calle 4', saleNumberPrefix: 'O' },
      });
      const there = await cashierWithShift(alpha, 'alfa-occidente', west.id);

      expect((await edit(there.cashier, saleId, paymentId, { amount: 1 })).status).toBe(403);
      expect((await remove(there.cashier, saleId, paymentId)).status).toBe(403);
      expect(await paymentsOf(saleId)).toBe(1);
    });

    it('con su turno en cierre o ya cerrado no se modifica (409), tampoco el propietario', async () => {
      const { cashier, shiftId, saleId, paymentId } = await saleWithAbono('alfa-cerrado');
      await expectedCashOf(cashier, shiftId);

      const inClosing = await edit(alpha.owner, saleId, paymentId, { amount: 1 });
      expect(inClosing.status).toBe(409);
      expect(inClosing.body.detail).toBe('Este turno está en cierre');

      const closed = await request(app)
        .post(`/api/v1/shifts/${shiftId}/close`)
        .set('cookie', await as(cashier))
        .set('idempotency-key', randomUUID())
        .send({ note: 'descuadre de prueba' });
      expect(closed.status).toBe(200);

      for (const res of [
        await edit(alpha.owner, saleId, paymentId, { amount: 1 }),
        await remove(cashier, saleId, paymentId),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.detail).toMatch(/turno cerrado/);
      }
      expect(await saleOf(alpha.owner, saleId)).toMatchObject({ paid: 4_000 });
    });

    it('otra organización, un abono de otra venta o uno que no existe son 404', async () => {
      const { cashier, saleId, paymentId } = await saleWithAbono('alfa-404');
      const otherSale = await sellOnCredit(cashier, alphaShop);

      for (const res of [
        await edit(beta.owner, saleId, paymentId, { amount: 1 }),
        await remove(beta.owner, saleId, paymentId),
        await edit(cashier, otherSale, paymentId, { amount: 1 }),
        await remove(cashier, saleId, randomUUID()),
      ]) {
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Abono no encontrado');
      }
      expect(await paymentsOf(saleId)).toBe(1);
    });

    it('sin sesión responde 401', async () => {
      const path = `/api/v1/sales/${randomUUID()}/payments/${randomUUID()}`;
      const edited = await request(app).patch(path).set('idempotency-key', randomUUID()).send({ amount: 1 });
      const removed = await request(app).delete(path).set('idempotency-key', randomUUID());

      assertMatchesContract(contract, edited, 'patch', PAYMENT);
      assertMatchesContract(contract, removed, 'delete', PAYMENT);
      expect([edited.status, removed.status]).toEqual([401, 401]);
    });

    it.each([[{ amount: 0 }], [{ amount: 'x' }], [{}]])('valida la edición (422): %o', async (body) => {
      expect((await edit(alpha.owner, randomUUID(), randomUUID(), body)).status).toBe(422);
    });

    it('un reintento con la misma clave repite la respuesta; otra petición con ella es 422', async () => {
      const { cashier, saleId, paymentId } = await saleWithAbono('alfa-clave-edicion');
      const editKey = randomUUID();
      const removeKey = randomUUID();

      const edited = await edit(cashier, saleId, paymentId, { amount: 1_000 }, editKey);
      expect((await edit(cashier, saleId, paymentId, { amount: 1_000 }, editKey)).body).toEqual(edited.body);
      expect((await edit(cashier, saleId, paymentId, { amount: 2_000 }, editKey)).status).toBe(422);

      const removed = await remove(cashier, saleId, paymentId, removeKey);
      const retry = await remove(cashier, saleId, paymentId, removeKey);
      expect(retry.status).toBe(200);
      expect(retry.body).toEqual(removed.body);
      expect((await remove(cashier, saleId, randomUUID(), removeKey)).status).toBe(422);
    });

    it('sin Idempotency-Key es 422', async () => {
      expect((await edit(alpha.owner, randomUUID(), randomUUID(), { amount: 1 }, null)).status).toBe(422);
      expect((await remove(alpha.owner, randomUUID(), randomUUID(), null)).status).toBe(422);
    });
  });

  it('un pago antiguo con el medio Crédito no cuenta como cobrado: el saldo es el total y se puede abonar entero', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-pago-viejo');
    const saleId = await sellOnCredit(cashier, alphaShop, { dueDate: '2026-01-01' });
    await db.salePayment.create({ data: { saleId, shiftId, paymentMethodId: alphaShop.credit, amount: 10_000 } });

    expect(await saleOf(cashier, saleId)).toMatchObject({ paid: 0, balance: 10_000, overdue: true });
    const overdue = await request(app)
      .get('/api/v1/sales')
      .query({ status: 'OVERDUE', limit: 100 })
      .set('cookie', await as(cashier));
    expect(overdue.body.data.map((sale: { id: string }) => sale.id)).toContain(saleId);
    const res = await pay(cashier, saleId, { paymentMethodId: alphaShop.cash, amount: 10_000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'PAID', paid: 10_000, balance: 0 });
  });

  it('un pago antiguo con el medio Crédito no se edita (422)', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-pago-viejo-edita');
    const saleId = await sellOnCredit(cashier, alphaShop);
    const old = await db.salePayment.create({
      data: { saleId, shiftId, paymentMethodId: alphaShop.credit, amount: 10_000 },
    });

    for (const body of [{ amount: 20 }, { reference: 'x' }]) {
      const res = await edit(cashier, saleId, old.id, body);
      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El medio de pago Crédito ya no se usa: ese pago no se puede editar');
    }
  });

});
