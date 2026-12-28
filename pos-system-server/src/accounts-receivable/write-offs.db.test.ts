import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDueReceivables } from '@pos/core/accounts-receivable';
import { WRITTEN_OFF_RAISE_MESSAGE } from '@pos/core/sale-queries';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW } from '../reports/report-workbook.js';

const SALES = '/api/v1/sales';
const SALE = '/api/v1/sales/{id}';
const SALE_WRITE_OFF = '/api/v1/sales/{id}/write-off';
const SALE_PAYMENTS = '/api/v1/sales/{id}/payments';
const SALE_PAYMENT = '/api/v1/sales/{id}/payments/{paymentId}';
const CANCEL = '/api/v1/sales/{id}/cancel';
const RECEIVABLE = '/api/v1/accounts-receivable';
const ACCOUNT = `${RECEIVABLE}/customers/{id}`;
const PREVIEW = `${RECEIVABLE}/customers/{id}/payment-allocation`;
const EXPORT = `${RECEIVABLE}/export`;
const OPENING_BALANCES = `${RECEIVABLE}/opening-balances`;
const OPENING_BALANCE = `${RECEIVABLE}/opening-balances/{id}`;
const OPENING_WRITE_OFF = `${RECEIVABLE}/opening-balances/{id}/write-off`;
const OPENING_PAYMENTS = `${RECEIVABLE}/opening-balances/{id}/payments`;
const OPENING_PAYMENT = `${RECEIVABLE}/opening-balances/{id}/payments/{paymentId}`;
const SPLIT = `${RECEIVABLE}/customers/{id}/payments`;
const NOW = new Date('2026-12-15T10:00:00-05:00');
const REASON = 'Se fue de la ciudad y no contesta el teléfono.';

interface Counter {
  member: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

describe('dar por perdido un saldo y deshacerlo (#911)', { timeout: 120_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let main: Counter;
  let admin: Member;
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
    {
      id = '',
      paymentId = '',
      body,
      key = null,
      query,
    }: { id?: string; paymentId?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id).replace('{paymentId}', paymentId)).set('cookie', await as(member));
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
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
    return { member, organizationId, storeId, sellerId: seller.id, productId: product.id, cashId: cash.id, shiftId: opened.body.id as string };
  };

  const customer = async (firstName: string, tenant = alpha) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName: `Herrera ${randomUUID().slice(0, 6)}` } })).id;

  const sell = async (
    counter: Counter,
    customerId: string,
    { day = '2026-10-10', dueDate = '2026-11-10', paid = 70_000, quantity = 2 } = {},
  ) => {
    const res = await send('post', SALES, counter.member, {
      key: randomUUID(),
      body: {
        sellerId: counter.sellerId,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      },
    });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const abonar = (member: Member, saleId: string, amount: number, paymentMethodId = main.cashId) =>
    send('post', SALE_PAYMENTS, member, { id: saleId, key: randomUUID(), body: { paymentMethodId, amount } });

  const luisSale = async () => {
    const luis = await customer('Luis');
    const saleId = await sell(main, luis);
    const abono = await abonar(main.member, saleId, 50_000);
    expect(abono.status).toBe(201);
    return { luis, saleId };
  };

  const writeOff = (saleId: string, member: Member = alpha.owner, body: object = { reason: REASON }, key: string | null = randomUUID()) =>
    send('post', SALE_WRITE_OFF, member, { id: saleId, key, body });

  const undo = (saleId: string, member: Member = alpha.owner) => send('delete', SALE_WRITE_OFF, member, { id: saleId });

  const saleOf = async (saleId: string, member: Member = alpha.owner) => {
    const res = await send('get', SALE, member, { id: saleId });
    expect(res.status).toBe(200);
    return res.body;
  };

  const receivable = async (member: Member = alpha.owner) => {
    const res = await send('get', RECEIVABLE, member);
    expect(res.status).toBe(200);
    return res.body;
  };

  const rowOf = async (customerId: string, member: Member = alpha.owner) =>
    (await receivable(member)).customers.find((row: { customer: { id: string } | null }) => row.customer?.id === customerId) ?? null;

  const overdueTotal = async (member: Member = alpha.owner) => {
    const res = await send('get', SALES, member, { query: { status: 'OVERDUE' } });
    expect(res.status).toBe(200);
    return res.body as { data: { id: string }[]; overdue: { total: number } };
  };

  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

  const openingBalance = async (customerId: string, { amount = 400_000, dueDate = '2026-10-02' } = {}) => {
    const res = await send('post', OPENING_BALANCES, alpha.owner, {
      key: randomUUID(),
      body: { customerId, storeId: alpha.store.id, amount, dueDate },
    });
    if (res.status !== 201) throw new Error(`opening ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-perdido');
    beta = await fixtures.createTenant('beta-perdido');
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Tienda Centro' } });
    main = await counterIn(alpha, alpha.store.id, 'alfa-perdido-caja');
    admin = main.member;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  describe('dar por perdido una venta a crédito', () => {
    it('pierde los $80.000 que faltan sin tocar el stock, los abonos, el estado ni el vencimiento', async () => {
      const { saleId } = await luisSale();
      const stockBefore = (await db.product.findUniqueOrThrow({ where: { id: main.productId } })).currentStock;
      const before = await saleOf(saleId);
      expect(before).toMatchObject({ status: 'CREDIT', overdue: true, total: 200_000, paid: 120_000, balance: 80_000, writeOff: null });

      const res = await writeOff(saleId);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'CREDIT',
        overdue: false,
        total: 200_000,
        paid: 120_000,
        balance: 80_000,
        dueDate: '2026-11-10',
        writeOff: { reason: REASON, markedAt: NOW.toISOString(), markedBy: { id: alpha.owner.id } },
      });
      expect(res.body.payments.map((payment: { amount: number }) => payment.amount)).toEqual(before.payments.map((payment: { amount: number }) => payment.amount));
      expect((await db.product.findUniqueOrThrow({ where: { id: main.productId } })).currentStock).toBe(stockBefore);
      expect((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status).toBe('PENDING');
    });

    it('el motivo es obligatorio y se guarda sin espacios de más', async () => {
      const { saleId } = await luisSale();

      expect((await writeOff(saleId, alpha.owner, { reason: '   ' })).status).toBe(422);
      expect((await writeOff(saleId, alpha.owner, {})).status).toBe(422);
      const ok = await writeOff(saleId, alpha.owner, { reason: '  Cerró el negocio  ' });
      expect(ok.status).toBe(201);
      expect(ok.body.writeOff.reason).toBe('Cerró el negocio');
    });

    it('marcar exige Idempotency-Key y repetir la misma clave no marca dos veces', async () => {
      const { saleId } = await luisSale();
      const key = randomUUID();

      expect((await writeOff(saleId, alpha.owner, { reason: REASON }, null)).status).toBe(422);
      const first = await writeOff(saleId, alpha.owner, { reason: REASON }, key);
      const again = await writeOff(saleId, alpha.owner, { reason: REASON }, key);

      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(await db.receivableWriteOff.count({ where: { saleId } })).toBe(1);
      expect(await auditOf('sale.written_off', saleId)).toHaveLength(1);
    });

    it('funciona aunque el turno de la venta ya esté cerrado', async () => {
      const closed = await counterIn(alpha, alpha.store.id, 'alfa-perdido-cerrado');
      const saleId = await sell(closed, await customer('Marta'));
      await db.cashShift.update({ where: { id: closed.shiftId }, data: { status: 'CLOSED', closedAt: NOW } });

      const res = await writeOff(saleId);

      expect(res.status).toBe(201);
      expect(res.body.balance).toBe(130_000);
    });

    it('una venta pagada, anulada o ya perdida se rechaza con 409', async () => {
      const paidSale = await sell(main, await customer('Pagó'), { paid: 200_000, dueDate: '2026-11-10' });
      const cancelled = await sell(main, await customer('Anulada'));
      expect((await send('post', CANCEL, alpha.owner, { id: cancelled, key: randomUUID(), body: { reason: 'Error' } })).status).toBe(200);
      const { saleId: lost } = await luisSale();
      expect((await writeOff(lost)).status).toBe(201);

      const answers = [await writeOff(paidSale), await writeOff(cancelled), await writeOff(lost)];

      expect(answers.map((res) => res.status)).toEqual([409, 409, 409]);
      expect(answers.map((res) => res.body.detail)).toEqual([
        'La venta ya está pagada: no tiene saldo para dar por perdido',
        'La venta está anulada: no tiene saldo para dar por perdido',
        'El saldo de esta venta ya está perdido',
      ]);
    });

    it('un saldo que todavía no vence también se puede dar por perdido', async () => {
      const saleId = await sell(main, await customer('Viajó'), { day: '2026-12-10', dueDate: '2027-01-10' });

      const res = await writeOff(saleId);

      expect(res.status).toBe(201);
      expect(res.body.balance).toBe(130_000);
    });
  });

  describe('dónde deja de contar', () => {
    it('sale de Cuentas por cobrar, la cuenta del cliente, el total vencido de Ventas y el Excel', async () => {
      const { luis, saleId } = await luisSale();
      const other = await sell(main, luis, { day: '2026-10-20', dueDate: '2026-11-20', paid: 60_000 });
      const before = await receivable();
      expect(await rowOf(luis)).toMatchObject({ balance: 220_000, overdue: 220_000, salesCount: 2 });
      const overdueBefore = await overdueTotal();

      expect((await writeOff(saleId)).status).toBe(201);

      const after = await receivable();
      expect(after.summary.total).toBe(before.summary.total - 80_000);
      expect(after.summary.overdue).toBe(before.summary.overdue - 80_000);
      expect(await rowOf(luis)).toMatchObject({ balance: 140_000, overdue: 140_000, salesCount: 1 });
      const account = (await send('get', ACCOUNT, alpha.owner, { id: luis })).body;
      expect(account.summary).toMatchObject({ balance: 140_000, overdue: 140_000, salesCount: 1 });
      expect(account.debts.map((debt: { saleId: string }) => debt.saleId)).toEqual([other]);
      const overdueAfter = await overdueTotal();
      expect(overdueAfter.overdue.total).toBe(overdueBefore.overdue.total - 80_000);
      expect(overdueAfter.data.map((sale) => sale.id)).not.toContain(saleId);

      const file = await request(app).get(EXPORT).set({ cookie: await as(alpha.owner) }).buffer(true).parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
      expect(file.status).toBe(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.body as unknown as ArrayBuffer);
      const sheet = workbook.worksheets[0]!;
      const numbers: unknown[] = [];
      sheet.eachRow((row, number) => {
        if (number > HEADER_ROW) numbers.push(...(row.values as unknown[]));
      });
      const lostNumber = (await saleOf(saleId)).saleNumber as string;
      expect(numbers).not.toContain(lostNumber);
      expect(numbers).toContain((await saleOf(other)).saleNumber);
    });

    it('el abono repartido no se aplica a un saldo perdido', async () => {
      const { luis, saleId } = await luisSale();
      const other = await sell(main, luis, { day: '2026-10-20', dueDate: '2026-11-20', paid: 60_000 });
      expect((await writeOff(saleId)).status).toBe(201);

      const preview = await send('get', PREVIEW, admin, { id: luis, query: { amount: 50_000 } });

      expect(preview.status).toBe(200);
      expect(preview.body.balance).toBe(140_000);
      expect(preview.body.lines.map((line: { saleId: string | null }) => line.saleId)).toEqual([other]);
    });

    it('un saldo perdido no recibe abonos y lo dice', async () => {
      const { saleId } = await luisSale();
      expect((await writeOff(saleId)).status).toBe(201);

      const res = await abonar(admin, saleId, 10_000);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este saldo se dio por perdido y no recibe abonos. Para cobrarlo, el propietario deshace la marca');
      expect((await saleOf(saleId)).paid).toBe(120_000);
    });

    it('no sale en el Aviso de vencimientos', async () => {
      const { saleId } = await luisSale();
      const dueIds = async () =>
        (await loadDueReceivables(db, alpha.organization.id, NOW)).flatMap((line) => (line.kind === 'SALE' ? [line.saleId] : []));
      expect(await dueIds()).toContain(saleId);

      expect((await writeOff(saleId)).status).toBe(201);

      expect(await dueIds()).not.toContain(saleId);
    });
  });

  describe('deshacer', () => {
    it('devuelve el saldo con su vencimiento de siempre y se puede volver a dar por perdido, cada vez en la Bitácora', async () => {
      const { luis, saleId } = await luisSale();
      expect((await writeOff(saleId)).status).toBe(201);

      const undone = await undo(saleId);

      expect(undone.status).toBe(200);
      expect(undone.body).toMatchObject({ overdue: true, balance: 80_000, dueDate: '2026-11-10', writeOff: null });
      expect(await rowOf(luis)).toMatchObject({ balance: 80_000, overdue: 80_000 });
      expect((await undo(saleId)).status).toBe(409);

      const again = await writeOff(saleId, alpha.owner, { reason: 'Otra vez no contesta' });
      expect(again.status).toBe(201);
      expect(again.body.writeOff.reason).toBe('Otra vez no contesta');
      expect(await db.receivableWriteOff.count({ where: { saleId } })).toBe(2);

      const marked = await auditOf('sale.written_off', saleId);
      const reverted = await auditOf('sale.write_off_undone', saleId);
      expect(marked.map((entry) => entry.newValues)).toEqual([
        { amount: 80_000, reason: REASON },
        { amount: 80_000, reason: 'Otra vez no contesta' },
      ]);
      expect(marked[0]).toMatchObject({ actorUserId: alpha.owner.id, action: 'UPDATE', storeId: alpha.store.id });
      expect(reverted).toHaveLength(1);
      expect(reverted[0]?.newValues).toEqual({ amount: 80_000 });
      expect(reverted[0]?.oldValues).toEqual({ reason: REASON, markedAt: NOW.toISOString() });
      const shown = await send('get', '/api/v1/audit-logs', alpha.owner, { query: { event: 'sale.written_off' } });
      expect(shown.status).toBe(200);
      const { saleNumber } = await saleOf(saleId);
      expect(shown.body.data.map((row: { description: string }) => row.description.replace(/\s/g, ' '))).toContain(`${saleNumber} por $ 80.000 · ${REASON}`);
    });

    it('anular una venta perdida sigue funcionando y quita la pérdida', async () => {
      const { saleId } = await luisSale();
      expect((await writeOff(saleId)).status).toBe(201);

      const res = await send('post', CANCEL, alpha.owner, { id: saleId, key: randomUUID(), body: { reason: 'Devolvió el taladro' } });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'CANCELLED', balance: 0, writeOff: null });
      expect((await undo(saleId)).status).toBe(409);
    });
  });

  describe('quién puede', () => {
    it('el administrador ve la marca de su tienda pero no marca ni deshace', async () => {
      const { saleId } = await luisSale();

      expect((await writeOff(saleId, admin)).status).toBe(403);
      expect((await writeOff(saleId)).status).toBe(201);
      expect((await undo(saleId, admin)).status).toBe(403);
      expect((await saleOf(saleId, admin)).writeOff).toMatchObject({ reason: REASON, markedBy: { id: alpha.owner.id } });
    });

    it('otra organización no la encuentra', async () => {
      const { saleId } = await luisSale();

      expect((await writeOff(saleId, beta.owner)).status).toBe(404);
      expect((await undo(saleId, beta.owner)).status).toBe(404);
      expect(await db.receivableWriteOff.count({ where: { saleId } })).toBe(0);
    });
  });

  describe('a la vez', () => {
    it('una marca y un abono repartido por todo el saldo: solo uno de los dos entra', async () => {
      for (let round = 0; round < 4; round += 1) {
        const { luis, saleId } = await luisSale();

        const [marked, split] = await Promise.all([
          writeOff(saleId),
          send('post', SPLIT, admin, {
            id: luis,
            key: randomUUID(),
            body: { amount: 80_000, paymentMethodId: main.cashId, allocation: [{ saleId, amount: 80_000 }] },
          }),
        ]);

        const sale = await saleOf(saleId);
        if (marked.status === 201) {
          expect(split.status).toBe(422);
          expect(split.body.detail).toBe('Este cliente no debe nada');
          expect(sale).toMatchObject({ balance: 80_000, paid: 120_000 });
          expect(sale.writeOff).not.toBeNull();
        } else {
          expect([split.status, marked.status]).toEqual([201, 409]);
          expect(sale).toMatchObject({ status: 'PAID', balance: 0, writeOff: null });
        }
      }
    });

    it('una marca y un abono a un saldo inicial por todo el saldo: solo uno de los dos entra', async () => {
      for (let round = 0; round < 4; round += 1) {
        const id = await openingBalance(await customer('Rápido'));

        const [marked, paid] = await Promise.all([
          send('post', OPENING_WRITE_OFF, alpha.owner, { id, key: randomUUID(), body: { reason: REASON } }),
          send('post', OPENING_PAYMENTS, admin, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 400_000 } }),
        ]);

        expect([marked.status, paid.status].sort()).toEqual([201, 409]);
        const balance = (await send('get', OPENING_BALANCE, alpha.owner, { id })).body;
        if (marked.status === 201) expect(balance).toMatchObject({ paid: 0, balance: 400_000, state: 'WRITTEN_OFF' });
        else expect(balance).toMatchObject({ paid: 400_000, balance: 0, writeOff: null });
      }
    });


    it('una marca y un abono por todo el saldo: solo uno de los dos entra', async () => {
      for (let round = 0; round < 4; round += 1) {
        const { saleId } = await luisSale();

        const [marked, paid] = await Promise.all([writeOff(saleId), abonar(admin, saleId, 80_000)]);

        expect([marked.status, paid.status].sort()).toEqual([201, 409]);
        const sale = await saleOf(saleId);
        if (marked.status === 201) {
          expect(sale).toMatchObject({ balance: 80_000, paid: 120_000 });
          expect(sale.writeOff).not.toBeNull();
        } else {
          expect(sale).toMatchObject({ status: 'PAID', balance: 0, writeOff: null });
        }
      }
    });
  });

  describe('corregir un abono de un saldo perdido', () => {
    it('subir el abono de una venta perdida da 409; bajarlo sí se puede', async () => {
      const luis = await customer('Luis');
      const saleId = await sell(main, luis);
      const abono = await abonar(main.member, saleId, 50_000);
      const abonoId = (abono.body.payments as { id: string; amount: number }[]).find((payment) => payment.amount === 50_000)?.id ?? '';
      expect((await writeOff(saleId)).status).toBe(201);

      const raised = await send('patch', SALE_PAYMENT, admin, { id: saleId, paymentId: abonoId, key: randomUUID(), body: { amount: 130_000 } });

      expect(raised.status).toBe(409);
      expect(raised.body.detail).toBe(WRITTEN_OFF_RAISE_MESSAGE);
      expect(await saleOf(saleId)).toMatchObject({ status: 'CREDIT', paid: 120_000, balance: 80_000, writeOff: { reason: REASON } });

      const lowered = await send('patch', SALE_PAYMENT, admin, { id: saleId, paymentId: abonoId, key: randomUUID(), body: { amount: 40_000 } });

      expect(lowered.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({ paid: 110_000, balance: 90_000, writeOff: { reason: REASON } });
    });

    it('subir el abono de un saldo inicial perdido da 409; bajarlo sí se puede', async () => {
      const id = await openingBalance(await customer('Tienda'));
      const abono = await send('post', OPENING_PAYMENTS, admin, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 100_000 } });
      expect(abono.status).toBe(201);
      const paymentId = abono.body.payments[0].id as string;
      expect((await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(201);

      const raised = await send('patch', OPENING_PAYMENT, admin, { id, paymentId, key: randomUUID(), body: { amount: 400_000 } });

      expect(raised.status).toBe(409);
      expect(raised.body.detail).toBe(WRITTEN_OFF_RAISE_MESSAGE);
      expect((await send('get', OPENING_BALANCE, alpha.owner, { id })).body).toMatchObject({ paid: 100_000, balance: 300_000 });

      const lowered = await send('patch', OPENING_PAYMENT, admin, { id, paymentId, key: randomUUID(), body: { amount: 60_000 } });

      expect(lowered.status).toBe(200);
      expect((await send('get', OPENING_BALANCE, alpha.owner, { id })).body).toMatchObject({ paid: 60_000, balance: 340_000, state: 'WRITTEN_OFF' });
    });
  });

  describe('saldo inicial', () => {
    it('marcar un saldo inicial pide Idempotency-Key y la misma clave no lo marca dos veces', async () => {
      const id = await openingBalance(await customer('Clave'));

      const missing = await send('post', OPENING_WRITE_OFF, alpha.owner, { id, body: { reason: REASON } });
      expect(missing.status).toBe(422);

      const key = randomUUID();
      const first = await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key, body: { reason: REASON } });
      const again = await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key, body: { reason: REASON } });

      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(again.body).toEqual(first.body);
      expect(await db.receivableWriteOff.count({ where: { customerOpeningBalanceId: id } })).toBe(1);
    });


    it('se da por perdido, sale de Cuentas por cobrar, no recibe abonos ni se edita, y se deshace', async () => {
      const clavo = await customer('Ferretería');
      const id = await openingBalance(clavo);
      expect(await rowOf(clavo)).toMatchObject({ balance: 400_000, overdue: 400_000, openingBalancesCount: 1 });

      expect((await send('post', OPENING_WRITE_OFF, admin, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(403);
      const res = await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key: randomUUID(), body: { reason: 'Cerró el negocio' } });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ balance: 400_000, paid: 0, writeOff: { reason: 'Cerró el negocio' }, canChange: false });
      expect(res.body.state).not.toBe('OVERDUE');
      expect(await rowOf(clavo)).toBeNull();
      expect((await send('get', OPENING_BALANCE, admin, { id })).body.writeOff).toMatchObject({ reason: 'Cerró el negocio' });
      const abono = await send('post', OPENING_PAYMENTS, admin, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 10_000 } });
      expect(abono.status).toBe(409);
      expect((await send('patch', OPENING_BALANCE, alpha.owner, { id, body: { amount: 300_000 } })).status).toBe(409);
      expect((await send('post', OPENING_WRITE_OFF, alpha.owner, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(409);
      expect(await auditOf('customer_opening_balance.written_off', id)).toHaveLength(1);

      const undone = await send('delete', OPENING_WRITE_OFF, alpha.owner, { id });

      expect(undone.status).toBe(200);
      expect(undone.body).toMatchObject({ state: 'OVERDUE', dueDate: '2026-10-02', writeOff: null, canChange: true });
      expect(await rowOf(clavo)).toMatchObject({ balance: 400_000, overdue: 400_000 });
      expect(await auditOf('customer_opening_balance.write_off_undone', id)).toHaveLength(1);
    });

    it('otra organización no encuentra el saldo inicial', async () => {
      const id = await openingBalance(await customer('Ajeno'));

      expect((await send('post', OPENING_WRITE_OFF, beta.owner, { id, key: randomUUID(), body: { reason: REASON } })).status).toBe(404);
    });
  });
});
