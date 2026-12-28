import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';
const SALE_WRITE_OFF = '/api/v1/sales/{id}/write-off';
const SALE_PAYMENTS = '/api/v1/sales/{id}/payments';
const CANCEL = '/api/v1/sales/{id}/cancel';
const WARNING = '/api/v1/customers/{id}/credit-warning';
const ACCOUNT = '/api/v1/accounts-receivable/customers/{id}';
const OPENING_BALANCES = '/api/v1/accounts-receivable/opening-balances';
const OPENING_WRITE_OFF = '/api/v1/accounts-receivable/opening-balances/{id}/write-off';
const OPENING_PAYMENTS = '/api/v1/accounts-receivable/opening-balances/{id}/payments';
const NOW = new Date('2026-12-15T10:00:00-05:00');
const REASON = 'Se fue de la ciudad y no contesta el teléfono.';

interface Counter {
  member: Member;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
}

describe('aviso al volver a fiarle a quien quedó mal (#915)', { timeout: 120_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let centro: Counter;
  let norte: Counter;
  let northStoreId: string;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const send = async (
    method: HttpMethod,
    path: string,
    member: Member,
    { id = '', body, key = null }: { id?: string; body?: object; key?: string | null } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', await as(member));
    if (key) pending = pending.set('idempotency-key', key);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const member = await fixtures.createUser(label);
    await db.membership.create({ data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await send('post', '/api/v1/shifts', member, { key: randomUUID(), body: { cashRegisterId: caja.id, base: 100_000 } });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Taladro ${label}`, costPrice: 65_000, salePrice: 100_000, currentStock: 50 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Carlos ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return { member, storeId, sellerId: seller.id, productId: product.id, cashId: cash.id };
  };

  const customer = async (firstName: string, tenant = alpha) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName: `Herrera ${randomUUID().slice(0, 6)}` } })).id;

  const sell = async (counter: Counter, customerId: string, { dueDate = '2026-11-10', paid = 80_000 } = {}) => {
    const res = await send('post', SALES, counter.member, {
      key: randomUUID(),
      body: {
        sellerId: counter.sellerId,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: '2026-10-10T10:00:00-05:00',
        items: [{ productId: counter.productId, quantity: 2 }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      },
    });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const loseSale = async (saleId: string) => {
    const res = await send('post', SALE_WRITE_OFF, alpha.owner, { id: saleId, key: randomUUID(), body: { reason: REASON } });
    if (res.status !== 201) throw new Error(`write-off ${res.status}: ${res.text}`);
  };

  const openingBalance = async (customerId: string, storeId: string, amount: number, dueDate: string) => {
    const res = await send('post', OPENING_BALANCES, alpha.owner, { key: randomUUID(), body: { customerId, storeId, amount, dueDate } });
    if (res.status !== 201) throw new Error(`opening ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const warning = async (customerId: string, member: Member = alpha.owner) => {
    const res = await send('get', WARNING, member, { id: customerId });
    expect(res.status).toBe(200);
    return res.body as { overdue: number; lost: number; store: { id: string; name: string } | null };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-aviso-fiar');
    beta = await fixtures.createTenant('beta-aviso-fiar');
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Tienda Centro' } });
    const north = await db.store.create({ data: { organizationId: alpha.organization.id, name: 'Tienda Norte', address: 'Calle 2 # 3-4' } });
    northStoreId = north.id;
    centro = await counterIn(alpha, alpha.store.id, 'alfa-aviso-centro');
    norte = await counterIn(alpha, northStoreId, 'alfa-aviso-norte');
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('dice $120.000 vencidos y $80.000 perdidos, con los dos tipos de saldo juntos', async () => {
    const luis = await customer('Luis');
    await sell(centro, luis, { paid: 80_000 });
    await loseSale(await sell(centro, luis, { paid: 120_000 }));

    expect(await warning(luis)).toEqual({ overdue: 120_000, lost: 80_000, store: null });

    await openingBalance(luis, alpha.store.id, 30_000, '2026-10-02');
    const lostOpening = await openingBalance(luis, alpha.store.id, 25_000, '2026-10-02');
    expect((await send('post', OPENING_WRITE_OFF, alpha.owner, { id: lostOpening, key: randomUUID(), body: { reason: REASON } })).status).toBe(201);

    expect(await warning(luis)).toEqual({ overdue: 150_000, lost: 105_000, store: null });
  });

  it('el vencido es el mismo de la cuenta del cliente', async () => {
    const ana = await customer('Ana');
    await sell(centro, ana, { paid: 0 });
    await sell(centro, ana, { paid: 50_000, dueDate: '2027-01-20' });
    await openingBalance(ana, alpha.store.id, 40_000, '2026-12-01');

    const account = await send('get', ACCOUNT, alpha.owner, { id: ana });

    expect((await warning(ana)).overdue).toBe(account.body.summary.overdue);
    expect(account.body.summary.overdue).toBe(240_000);
  });

  it('si solo hay uno de los dos, el otro viene en cero', async () => {
    const soloVencido = await customer('Vencido');
    await sell(centro, soloVencido, { paid: 100_000 });
    const soloPerdido = await customer('Perdido');
    await loseSale(await sell(centro, soloPerdido, { paid: 20_000 }));

    expect(await warning(soloVencido)).toEqual({ overdue: 100_000, lost: 0, store: null });
    expect(await warning(soloPerdido)).toEqual({ overdue: 0, lost: 180_000, store: null });
  });

  it('un cliente al día, sin deudas o con saldo por vencer no tiene aviso', async () => {
    const aldia = await customer('AlDia');
    await sell(centro, aldia, { paid: 100_000, dueDate: '2027-01-20' });
    await sell(centro, aldia, { paid: 200_000, dueDate: '2026-11-10' });
    const nuevo = await customer('Nuevo');

    expect(await warning(aldia)).toEqual({ overdue: 0, lost: 0, store: null });
    expect(await warning(nuevo)).toEqual({ overdue: 0, lost: 0, store: null });
  });

  it('lo vencido vence al día siguiente: el día del vencimiento todavía no avisa', async () => {
    const hoy = await customer('Hoy');
    await sell(centro, hoy, { paid: 0, dueDate: '2026-12-15' });
    const ayer = await customer('Ayer');
    await sell(centro, ayer, { paid: 0, dueDate: '2026-12-14' });

    expect((await warning(hoy)).overdue).toBe(0);
    expect((await warning(ayer)).overdue).toBe(200_000);
  });

  it('lo recuperado deja de ser perdido y al pagarlo todo el aviso desaparece', async () => {
    const luis = await customer('Recupera');
    const saleId = await sell(centro, luis, { paid: 120_000 });
    await loseSale(saleId);
    vi.setSystemTime(new Date('2026-12-20T10:00:00-05:00'));

    const parcial = await send('post', SALE_PAYMENTS, centro.member, { id: saleId, key: randomUUID(), body: { paymentMethodId: centro.cashId, amount: 50_000 } });
    expect(parcial.status).toBe(201);
    expect(await warning(luis)).toEqual({ overdue: 0, lost: 30_000, store: null });

    const resto = await send('post', SALE_PAYMENTS, centro.member, { id: saleId, key: randomUUID(), body: { paymentMethodId: centro.cashId, amount: 30_000 } });
    expect(resto.status).toBe(201);
    expect(await warning(luis)).toEqual({ overdue: 0, lost: 0, store: null });
    vi.setSystemTime(NOW);
  });

  it('un saldo inicial perdido y recuperado en parte cuenta lo que sigue perdido', async () => {
    const luis = await customer('InicialRecupera');
    const id = await openingBalance(luis, alpha.store.id, 100_000, '2026-10-02');
    expect((await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(201);
    vi.setSystemTime(new Date('2026-12-20T10:00:00-05:00'));
    const abono = await send('post', OPENING_PAYMENTS, centro.member, { id, key: randomUUID(), body: { paymentMethodId: centro.cashId, amount: 40_000 } });
    expect(abono.status).toBe(201);

    expect(await warning(luis)).toEqual({ overdue: 0, lost: 60_000, store: null });
    vi.setSystemTime(NOW);
  });

  it('deshacer la marca devuelve el saldo a lo vencido y anular la venta quita la pérdida', async () => {
    const luis = await customer('Deshace');
    const undone = await sell(centro, luis, { paid: 120_000 });
    await loseSale(undone);
    expect((await warning(luis)).lost).toBe(80_000);
    expect((await send('delete', SALE_WRITE_OFF, alpha.owner, { id: undone })).status).toBe(200);
    expect(await warning(luis)).toEqual({ overdue: 80_000, lost: 0, store: null });

    const marta = await customer('Anula');
    const cancelled = await sell(centro, marta, { paid: 0 });
    await loseSale(cancelled);
    expect((await warning(marta)).lost).toBe(200_000);
    expect((await send('post', CANCEL, alpha.owner, { id: cancelled, key: randomUUID(), body: { reason: 'Devolvió la mercancía' } })).status).toBe(200);
    expect(await warning(marta)).toEqual({ overdue: 0, lost: 0, store: null });
  });

  describe('el administrador ve solo su tienda', () => {
    it('suma lo de su tienda, dice cuál es y no ve lo de la otra', async () => {
      const luis = await customer('DosTiendas');
      await sell(centro, luis, { paid: 80_000 });
      await sell(norte, luis, { paid: 100_000 });
      await loseSale(await sell(norte, luis, { paid: 0 }));
      const lostOpening = await openingBalance(luis, alpha.store.id, 25_000, '2026-10-02');
      expect((await send('post', OPENING_WRITE_OFF, alpha.owner, { id: lostOpening, key: randomUUID(), body: { reason: REASON } })).status).toBe(201);

      expect(await warning(luis, alpha.owner)).toEqual({ overdue: 220_000, lost: 225_000, store: null });
      expect(await warning(luis, centro.member)).toEqual({
        overdue: 120_000,
        lost: 25_000,
        store: { id: alpha.store.id, name: 'Tienda Centro' },
      });
      expect(await warning(luis, norte.member)).toEqual({
        overdue: 100_000,
        lost: 200_000,
        store: { id: northStoreId, name: 'Tienda Norte' },
      });
    });

    it('si el cliente no debe nada en su tienda, todo en cero', async () => {
      const luis = await customer('SoloNorte');
      await sell(norte, luis, { paid: 0 });

      expect(await warning(luis, centro.member)).toEqual({ overdue: 0, lost: 0, store: { id: alpha.store.id, name: 'Tienda Centro' } });
    });
  });

  describe('aislamiento por organización', () => {
    it('el cliente de otro negocio responde 404, sea quien sea quien pregunta', async () => {
      const ajeno = await customer('Ajeno');

      const betaAdmin = (await counterIn(beta, beta.store.id, 'beta-aviso-caja')).member;
      for (const member of [beta.owner, betaAdmin]) {
        const res = await send('get', WARNING, member, { id: ajeno });
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('No existe ese cliente');
      }
    });

    it('un cliente borrado o un id que no existe responde 404 y uno mal formado 422', async () => {
      const borrado = await customer('Borrado');
      await db.customer.update({ where: { id: borrado }, data: { isDeleted: true, deletedAt: NOW } });

      expect((await send('get', WARNING, alpha.owner, { id: borrado })).status).toBe(404);
      expect((await send('get', WARNING, alpha.owner, { id: randomUUID() })).status).toBe(404);
      expect((await send('get', WARNING, alpha.owner, { id: 'no-es-un-uuid' })).status).toBe(422);
    });

    it('lo de otro negocio nunca suma', async () => {
      const luis = await customer('Aislado');
      await sell(centro, luis, { paid: 100_000 });
      const otro = await customer('Aislado', beta);
      await db.customerOpeningBalance.create({
        data: { organizationId: beta.organization.id, customerId: otro, storeId: beta.store.id, amount: 999_000, dueDate: new Date('2026-10-02'), createdById: beta.owner.id },
      });

      expect(await warning(luis)).toEqual({ overdue: 100_000, lost: 0, store: null });
      expect(await warning(otro, beta.owner)).toEqual({ overdue: 999_000, lost: 0, store: null });
    });
  });

  it('exige sesión', async () => {
    const res = await request(app).get(WARNING.replace('{id}', randomUUID()));

    expect(res.status).toBe(401);
  });
});
