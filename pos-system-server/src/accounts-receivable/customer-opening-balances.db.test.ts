import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const RECEIVABLE = '/api/v1/accounts-receivable';
const ACCOUNT = '/api/v1/accounts-receivable/customers/{id}';
const OPENING_BALANCES = '/api/v1/accounts-receivable/opening-balances';
const OPENING_BALANCE = '/api/v1/accounts-receivable/opening-balances/{id}';
const CUSTOMER = '/api/v1/customers/{id}';
const STORE = '/api/v1/stores/{id}';
const NOW = new Date('2026-12-28T10:00:00-05:00');

interface Receivable {
  summary: { total: number; overdue: number; openingBalances: { balance: number; overdue: number } | null; upcoming: { amount: number; count: number } };
  customers: { customer: { id: string } | null; balance: number; overdue: number; salesCount: number; openingBalancesCount: number; oldestDueDate: string | null }[];
}

describe('cuentas por cobrar: saldos iniciales de clientes (#900)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let norteId: string;
  let betaCustomerId: string;
  let contract: OpenApiDocument;

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { id = '', body, key = null, query }: { id?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const customer = async (firstName: string, lastName = randomUUID().slice(0, 8), tenant = alpha) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC' } })).id;

  const note = (body: object, { cookie = owner, key = randomUUID() as string | null } = {}) =>
    send('post', OPENING_BALANCES, cookie, { key, body });

  const noted = async (body: object) => {
    const res = await note({ storeId: alpha.store.id, amount: 150_000, dueDate: '2027-01-15', ...body });
    if (res.status !== 201) throw new Error(`note ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const receivable = async (cookie = owner): Promise<Receivable> => {
    const res = await send('get', RECEIVABLE, cookie);
    expect(res.status).toBe(200);
    return res.body as Receivable;
  };

  const rowOf = (data: Receivable, customerId: string) => data.customers.find((row) => row.customer?.id === customerId);

  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-si');
    beta = await fixtures.createTenant('beta-si');
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Centro' } });
    norteId = (await db.store.create({ data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2' } })).id;
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    betaCustomerId = await customer('Ajena', 'Beta', beta);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  describe('anotar', () => {
    it('suma lo que ya debía en Cuentas por cobrar y en la cuenta del cliente, sin contarlo como venta', async () => {
      const carmen = await customer('Carmen', 'Ruiz');
      const before = await receivable();

      const res = await note({ customerId: carmen, storeId: alpha.store.id, amount: 150_000, dueDate: '2027-01-15', notes: 'Fiado de la libreta' });
      const after = await receivable();
      const account = await send('get', ACCOUNT, owner, { id: carmen });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        customer: { id: carmen, firstName: 'Carmen', lastName: 'Ruiz' },
        store: { id: alpha.store.id, name: 'Centro' },
        amount: 150_000,
        paid: 0,
        balance: 150_000,
        dueDate: '2027-01-15',
        state: 'LATER',
        notes: 'Fiado de la libreta',
        createdBy: { name: alpha.owner.name },
        payments: [],
        canChange: true,
      });
      expect(after.summary.total - before.summary.total).toBe(150_000);
      expect(after.summary.overdue).toBe(before.summary.overdue);
      expect(after.summary.openingBalances?.balance).toBe((before.summary.openingBalances?.balance ?? 0) + 150_000);
      expect(rowOf(after, carmen)).toEqual({
        customer: expect.objectContaining({ id: carmen }),
        balance: 150_000,
        overdue: 0,
        salesCount: 0,
        openingBalancesCount: 1,
        oldestDueDate: '2027-01-15',
      });
      expect(account.body.summary).toMatchObject({ balance: 150_000, overdue: 0, salesCount: 0, openingBalancesCount: 1 });
      expect(account.body.debts).toEqual([
        expect.objectContaining({
          kind: 'OPENING_BALANCE',
          openingBalanceId: res.body.id,
          saleId: null,
          saleNumber: null,
          dueDate: '2027-01-15',
          total: 150_000,
          paid: 0,
          balance: 150_000,
          state: 'LATER',
          store: { id: alpha.store.id, name: 'Centro' },
        }),
      ]);
    });

    it('con un vencimiento pasado sale vencido, y uno de los próximos 7 días suma en esa ventana', async () => {
      const ferreteria = await customer('Ferretería', 'El Clavo');
      const before = await receivable();

      const pastId = await noted({ customerId: ferreteria, amount: 400_000, dueDate: '2026-10-02' });
      await noted({ customerId: ferreteria, amount: 90_000, dueDate: '2026-12-30' });
      const after = await receivable();
      const past = await send('get', OPENING_BALANCE, owner, { id: pastId });

      expect(past.body).toMatchObject({ state: 'OVERDUE', dueDate: '2026-10-02' });
      expect(after.summary.overdue - before.summary.overdue).toBe(400_000);
      expect(after.summary.upcoming.amount - before.summary.upcoming.amount).toBe(90_000);
      expect(after.summary.upcoming.count - before.summary.upcoming.count).toBe(1);
      expect(rowOf(after, ferreteria)).toMatchObject({ balance: 490_000, overdue: 400_000, openingBalancesCount: 2, oldestDueDate: '2026-10-02' });
      expect(after.customers[0]?.customer?.id).toBe(ferreteria);
    });

    it('crea el cliente en el mismo paso, con su registro en la Bitácora', async () => {
      const document = randomUUID().slice(0, 8);
      const res = await note({
        customer: { firstName: 'Pedro', lastName: 'Vargas', document, phone: '312 774 0951' },
        storeId: norteId,
        amount: 90_000,
        dueDate: '2026-12-30',
      });

      expect(res.status).toBe(201);
      const created = await db.customer.findFirstOrThrow({ where: { organizationId: alpha.organization.id, document } });
      expect(res.body.customer).toMatchObject({ id: created.id, firstName: 'Pedro', lastName: 'Vargas', phone: '312 774 0951' });
      expect(created.isActive).toBe(true);
      expect(await auditOf('customer.created', created.id)).toHaveLength(1);
    });

    it('si el cliente nuevo no se puede crear no queda nada', async () => {
      const document = randomUUID().slice(0, 8);
      await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Ya', lastName: 'Existe', document } });
      const count = await db.customerOpeningBalance.count({ where: { organizationId: alpha.organization.id } });

      const res = await note({ customer: { firstName: 'Otra', lastName: 'Persona', document }, storeId: alpha.store.id, amount: 1_000, dueDate: '2027-01-15' });

      expect(res.status).toBe(409);
      expect(await db.customerOpeningBalance.count({ where: { organizationId: alpha.organization.id } })).toBe(count);
    });

    it('rechaza lo que no se puede anotar', async () => {
      const carmen = await customer('Carmen');
      const base = { customerId: carmen, storeId: alpha.store.id, amount: 150_000, dueDate: '2027-01-15' };

      const results = [
        await note({ ...base, amount: 0 }),
        await note({ customerId: carmen, storeId: alpha.store.id, amount: 150_000 }),
        await note({ ...base, dueDate: '2027-02-30' }),
        await note({ storeId: alpha.store.id, amount: 1_000, dueDate: '2027-01-15' }),
        await note({ ...base, customer: { firstName: 'Doble', lastName: 'Cliente' } }),
        await note({ ...base, customerId: betaCustomerId }),
        await note({ ...base, storeId: beta.store.id }),
        await note(base, { key: null }),
      ];

      expect(results.map((res) => res.status)).toEqual([422, 422, 422, 422, 422, 422, 422, 422]);
      expect(results[5]?.body.detail).toBe('El cliente no existe');
      expect(results[6]?.body.detail).toBe('La tienda no existe');
    });

    it('repetir con la misma Idempotency-Key no lo anota dos veces', async () => {
      const carmen = await customer('Carmen');
      const key = randomUUID();
      const body = { customerId: carmen, storeId: alpha.store.id, amount: 150_000, dueDate: '2027-01-15' };

      const first = await note(body, { key });
      const second = await note(body, { key });

      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body.id).toBe(first.body.id);
      expect(await db.customerOpeningBalance.count({ where: { customerId: carmen } })).toBe(1);
    });

    it('queda en la Bitácora con el cliente, la tienda y el monto', async () => {
      const carmen = await customer('Carmen', 'Bitácora');
      const id = await noted({ customerId: carmen, notes: 'Libreta' });

      const [entry] = await auditOf('customer_opening_balance.created', id);
      const shown = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'customer_opening_balance.created' } });

      expect(entry?.newValues).toMatchObject({ customerId: carmen, storeId: alpha.store.id, amount: 150_000, dueDate: '2027-01-15', notes: 'Libreta' });
      expect(shown.body.data).toContainEqual(
        expect.objectContaining({ id: entry?.id, eventLabel: 'Saldo inicial de cliente anotado', theme: 'SALES', description: expect.stringContaining('Carmen Bitácora') }),
      );
    });
  });

  describe('editar y borrar', () => {
    it('el propietario lo corrige y queda en la Bitácora solo lo que cambió', async () => {
      const carmen = await customer('Carmen');
      const id = await noted({ customerId: carmen, notes: 'Libreta' });

      const res = await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 120_000, dueDate: '2026-12-01', storeId: norteId } });
      const [entry] = await auditOf('customer_opening_balance.updated', id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ amount: 120_000, balance: 120_000, dueDate: '2026-12-01', state: 'OVERDUE', store: { id: norteId }, notes: 'Libreta' });
      expect(entry?.oldValues).toMatchObject({ amount: 150_000, dueDate: '2027-01-15', storeId: alpha.store.id });
      expect(entry?.newValues).toMatchObject({ amount: 120_000, dueDate: '2026-12-01', storeId: norteId });
      expect(entry?.newValues).not.toHaveProperty('notes');
    });

    it('lo pasa a otro cliente', async () => {
      const carmen = await customer('Carmen');
      const rosa = await customer('Rosa');
      const id = await noted({ customerId: carmen });

      const res = await send('patch', OPENING_BALANCE, owner, { id, body: { customerId: rosa } });
      const after = await receivable();

      expect(res.body.customer.id).toBe(rosa);
      expect(rowOf(after, carmen)).toBeUndefined();
      expect(rowOf(after, rosa)).toMatchObject({ balance: 150_000 });
    });

    it('borrarlo es lógico: deja de sumar y queda en la Bitácora cómo estaba', async () => {
      const carmen = await customer('Carmen');
      const id = await noted({ customerId: carmen });

      const res = await send('delete', OPENING_BALANCE, owner, { id });
      const again = await send('get', OPENING_BALANCE, owner, { id });
      const [entry] = await auditOf('customer_opening_balance.deleted', id);

      expect(res.status).toBe(200);
      expect(again.status).toBe(404);
      expect(rowOf(await receivable(), carmen)).toBeUndefined();
      expect(await db.customerOpeningBalance.findUniqueOrThrow({ where: { id } })).toMatchObject({ isDeleted: true, deletedAt: expect.any(Date) });
      expect(entry?.oldValues).toMatchObject({ customerId: carmen, amount: 150_000, dueDate: '2027-01-15' });
    });

    it('un cliente con saldos iniciales no se borra, solo se desactiva', async () => {
      const carmen = await customer('Carmen');
      const id = await noted({ customerId: carmen });

      const blocked = await send('delete', CUSTOMER, owner, { id: carmen });
      await send('delete', OPENING_BALANCE, owner, { id });
      const allowed = await send('delete', CUSTOMER, owner, { id: carmen });

      expect(blocked.status).toBe(422);
      expect(blocked.body.detail).toBe(
        'No se puede eliminar el cliente porque tiene saldos iniciales. Desactívalo: no saldrá al vender, pero su saldo sigue en Cuentas por cobrar.',
      );
      expect(allowed.status).toBe(200);
    });

    it('un cliente desactivado con saldo inicial sigue en Cuentas por cobrar', async () => {
      const carmen = await customer('Carmen');
      await noted({ customerId: carmen });

      await db.customer.update({ where: { id: carmen }, data: { isActive: false } });

      expect(rowOf(await receivable(), carmen)).toMatchObject({ balance: 150_000, customer: { isActive: false } });
    });
  });

  describe('roles y negocios', () => {
    it('el administrador ve los de su tienda pero no los anota, cambia ni borra', async () => {
      const carmen = await customer('Carmen');
      const centro = await noted({ customerId: carmen, amount: 100_000 });
      const norte = await noted({ customerId: carmen, amount: 30_000, storeId: norteId });

      const results = [
        await note({ customerId: carmen, storeId: alpha.store.id, amount: 1_000, dueDate: '2027-01-15' }, { cookie: admin }),
        await send('patch', OPENING_BALANCE, admin, { id: centro, body: { amount: 1 } }),
        await send('delete', OPENING_BALANCE, admin, { id: centro }),
        await send('get', OPENING_BALANCE, admin, { id: centro }),
        await send('get', OPENING_BALANCE, admin, { id: norte }),
      ];
      const seen = await receivable(admin);

      expect(results.map((res) => res.status)).toEqual([403, 403, 403, 200, 404]);
      expect(results[3]?.body).toMatchObject({ amount: 100_000, canChange: false });
      expect(rowOf(seen, carmen)).toMatchObject({ balance: 100_000, openingBalancesCount: 1 });
    });

    it('otro negocio no lo ve ni lo toca', async () => {
      const carmen = await customer('Carmen');
      const id = await noted({ customerId: carmen });

      const results = [
        await send('get', OPENING_BALANCE, betaOwner, { id }),
        await send('patch', OPENING_BALANCE, betaOwner, { id, body: { amount: 1 } }),
        await send('delete', OPENING_BALANCE, betaOwner, { id }),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404]);
      expect((await receivable(betaOwner)).summary.total).toBe(0);
      expect((await send('get', OPENING_BALANCE, owner, { id })).body).toMatchObject({ amount: 150_000 });
    });
  });

  describe('no es una venta', () => {
    it('no cambia los reportes de ventas, la ganancia, el Panel ni el stock', async () => {
      const period = { from: '2026-10-01', to: '2027-01-31' };
      const reads = async () =>
        Promise.all([
          send('get', '/api/v1/reports/sales/detailed', owner, { query: { ...period, period: 'month' } }),
          send('get', '/api/v1/reports/financial/profit-loss', owner, { query: period }),
          send('get', '/api/v1/reports/financial/cash-flow', owner, { query: period }),
          send('get', '/api/v1/dashboard/kpis', owner),
          db.stockMovement.count({ where: { organizationId: alpha.organization.id } }),
          db.sale.count({ where: { organizationId: alpha.organization.id } }),
        ]);
      const before = await reads();

      await noted({ customerId: await customer('Carmen'), amount: 777_000, dueDate: '2026-11-01' });
      const after = await reads();

      expect(after.slice(0, 4).map((res) => (res as request.Response).body)).toEqual(before.slice(0, 4).map((res) => (res as request.Response).body));
      expect(after.slice(4)).toEqual(before.slice(4));
    });
  });
  describe('revisión del PR #926', () => {
    const valuesOf = async (event: string, id: string) =>
      JSON.stringify((await auditOf(event, id)).map((entry) => [entry.oldValues, entry.newValues]));

    it('la Bitácora guarda ids y no nombres, y la descripción los resuelve al leer', async () => {
      const carmen = await customer('Carmen', 'Sinnombre');
      const rosa = await customer('Rosa', 'Sinnombre');
      const id = await noted({ customerId: carmen });

      await send('patch', OPENING_BALANCE, owner, { id, body: { customerId: rosa } });
      await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 90_000 } });
      await send('delete', OPENING_BALANCE, owner, { id });
      const [moved, corrected] = await auditOf('customer_opening_balance.updated', id);
      const shown = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'customer_opening_balance.updated' } });

      for (const event of ['created', 'updated', 'deleted']) {
        const stored = await valuesOf(`customer_opening_balance.${event}`, id);
        expect(stored).not.toContain('Sinnombre');
        expect(stored).not.toContain('"customer"');
      }
      expect(moved?.oldValues).toEqual({ customerId: carmen });
      expect(moved?.newValues).toEqual({ customerId: rosa });
      expect(corrected?.oldValues).toEqual({ customerId: rosa, amount: 150_000 });
      expect(shown.body.data).toContainEqual(
        expect.objectContaining({ id: moved?.id, description: expect.stringContaining('cliente Carmen Sinnombre → Rosa Sinnombre') }),
      );
      expect(shown.body.data).toContainEqual(
        expect.objectContaining({ id: corrected?.id, description: expect.stringMatching(/^Rosa Sinnombre: monto/) }),
      );
    });

    it('no anota el saldo de un cliente que se está borrando a la vez', async () => {
      const carmen = await customer('Carmen', 'Carrera');
      let noting: Promise<request.Response> | undefined;

      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM customers WHERE id = ${carmen}::uuid FOR NO KEY UPDATE`;
        noting = note({ customerId: carmen, storeId: alpha.store.id, amount: 5_000, dueDate: '2027-01-15' });
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await tx.customer.update({ where: { id: carmen }, data: { isDeleted: true, deletedAt: new Date() } });
      }, { timeout: 20_000 });
      const res = await noting;

      expect(res?.status).toBe(422);
      expect(res?.body.detail).toBe('El cliente no existe');
      expect(await db.customerOpeningBalance.count({ where: { customerId: carmen } })).toBe(0);
    });

    it('tampoco lo pasa a un cliente que se está borrando a la vez', async () => {
      const carmen = await customer('Carmen');
      const rosa = await customer('Rosa', 'Carrera');
      const id = await noted({ customerId: carmen });
      let moving: Promise<request.Response> | undefined;

      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM customers WHERE id = ${rosa}::uuid FOR NO KEY UPDATE`;
        moving = send('patch', OPENING_BALANCE, owner, { id, body: { customerId: rosa } });
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await tx.customer.update({ where: { id: rosa }, data: { isDeleted: true, deletedAt: new Date() } });
      }, { timeout: 20_000 });
      const res = await moving;

      expect(res?.status).toBe(422);
      expect((await db.customerOpeningBalance.findUniqueOrThrow({ where: { id } })).customerId).toBe(carmen);
    });

    it('se anota a un cliente desactivado', async () => {
      const carmen = await customer('Carmen');
      await db.customer.update({ where: { id: carmen }, data: { isActive: false } });

      expect((await note({ customerId: carmen, storeId: alpha.store.id, amount: 1_000, dueDate: '2027-01-15' })).status).toBe(201);
    });

    it('el documento del cliente nuevo se guarda sin puntos ni espacios', async () => {
      const digits = `${Date.now()}`.slice(-9);
      const dotted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}. ${digits.slice(6)}`;

      const res = await note({
        customer: { firstName: 'Luz', lastName: 'Puntos', document: dotted, documentType: 'CC' },
        storeId: alpha.store.id,
        amount: 1_000,
        dueDate: '2027-01-15',
      });
      const again = await note({
        customer: { firstName: 'Luz', lastName: 'Otra', document: digits, documentType: 'CC' },
        storeId: alpha.store.id,
        amount: 1_000,
        dueDate: '2027-01-15',
      });

      expect(res.status).toBe(201);
      expect((await db.customer.findUniqueOrThrow({ where: { id: res.body.customer.id } })).document).toBe(digits);
      expect(again.status).toBe(409);
    });

    it('no lo pasa a un cliente ni a una tienda de otro negocio', async () => {
      const id = await noted({ customerId: await customer('Carmen') });

      const results = [
        await send('patch', OPENING_BALANCE, owner, { id, body: { customerId: betaCustomerId } }),
        await send('patch', OPENING_BALANCE, owner, { id, body: { storeId: beta.store.id } }),
      ];

      expect(results.map((res) => [res.status, res.body.detail])).toEqual([
        [422, 'El cliente no existe'],
        [422, 'La tienda no existe'],
      ]);
      expect(await send('get', OPENING_BALANCE, owner, { id })).toMatchObject({ body: { store: { id: alpha.store.id }, amount: 150_000 } });
    });

    it('el propietario filtra por tienda', async () => {
      const carmen = await customer('Carmen', 'Filtro');
      await noted({ customerId: carmen, amount: 100_000 });
      await noted({ customerId: carmen, amount: 30_000, storeId: norteId });

      const res = await send('get', RECEIVABLE, owner, { query: { storeId: norteId } });

      expect(res.status).toBe(200);
      expect(rowOf(res.body as Receivable, carmen)).toMatchObject({ balance: 30_000, openingBalancesCount: 1 });
    });

    it('una tienda con saldos iniciales no se borra', async () => {
      const sur = (await db.store.create({ data: { organizationId: alpha.organization.id, name: `Sur ${randomUUID().slice(0, 4)}`, address: 'Calle 3' } })).id;
      const id = await noted({ customerId: await customer('Carmen'), storeId: sur });

      const blocked = await send('delete', STORE, owner, { id: sur });
      await send('delete', OPENING_BALANCE, owner, { id });
      const allowed = await send('delete', STORE, owner, { id: sur });

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('No se puede eliminar la tienda. Tiene 1 saldo(s) inicial(es) de clientes. Desactívala en su lugar.');
      expect(allowed.status).toBe(200);
    });
  });
});
