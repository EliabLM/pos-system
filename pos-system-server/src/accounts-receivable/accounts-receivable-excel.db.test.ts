import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REPORT_COLUMNS } from '@pos/core/report-columns';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW, XLSX_MEDIA_TYPE } from '../reports/report-workbook.js';

const EXPORT = '/api/v1/accounts-receivable/export';
const SCREEN = '/api/v1/accounts-receivable';
const NOW = new Date('2026-12-28T10:00:00-05:00');

const HEADERS = Object.values(REPORT_COLUMNS.accountsReceivable);

const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  creditId: string;
  shiftId: string;
}

describe('el Excel de Cuentas por cobrar por HTTP (#905)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let empty: Tenant;
  let centro: Counter;
  let norte: Counter;
  let betaCounter: Counter;
  let contract: OpenApiDocument;
  const sales = {} as Record<'clavo' | 'marta1' | 'marta2' | 'marta3' | 'sinCliente' | 'jorge' | 'beta', string>;
  const numbers = {} as Record<keyof typeof sales, string>;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string, cashier?: Member): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const member = cashier ?? (await fixtures.createUser(label));
    if (!cashier) {
      await db.membership.create({ data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: storeId } });
    }
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 10_000, currentStock: 10_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    const credit = await db.paymentMethod.create({ data: { organizationId, name: `Fiado ${label}`, type: 'CREDIT' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      creditId: credit.id,
      shiftId: opened.body.id as string,
    };
  };

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC' } })).id;

  const sellOn = async (
    counter: Counter,
    { units, dueDate, customerId, paid = 0, day = '2026-11-20' }: { units: number; dueDate: string; customerId: string | null; paid?: number; day?: string },
  ) => {
    const placeholder = customerId
      ? null
      : await db.customer.create({ data: { organizationId: counter.organizationId, firstName: 'Antes', lastName: randomUUID() } });
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder?.id,
        status: 'CREDIT',
        dueDate,
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity: units }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    if (placeholder) await db.sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    return res.body.id as string;
  };

  const download = async (member: Member, query: Record<string, string> = {}) =>
    request(app).get(EXPORT).query(query).set({ cookie: await as(member) }).buffer(true).parse(binary);

  const openSheet = async (body: Buffer) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(body as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0]!;
    const headers = (worksheet.getRow(HEADER_ROW).values as unknown[]).slice(1) as string[];
    const rows: Array<Record<string, ExcelJS.CellValue>> = [];
    worksheet.eachRow((row, number) => {
      if (number <= HEADER_ROW) return;
      rows.push(Object.fromEntries(headers.map((header, index) => [header, row.getCell(index + 1).value])));
    });
    return { worksheet, headers, rows };
  };

  const [CUSTOMER, TYPE, NUMBER, STORE, DUE, TOTAL, PAID, BALANCE, OVERDUE] = HEADERS as [
    string, string, string, string, string, string, string, string, string,
  ];

  const simple = (row: Record<string, ExcelJS.CellValue>) => [
    row[CUSTOMER],
    row[TYPE],
    row[STORE],
    row[DUE],
    row[TOTAL],
    row[PAID],
    row[BALANCE],
    row[OVERDUE],
  ];
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

  const exportsOf = (organizationId: string) =>
    db.auditLog.findMany({
      where: { organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
      orderBy: { sequence: 'asc' },
    });

  const screen = async (member: Member, query: Record<string, string> = {}) => {
    const res = await request(app).get(SCREEN).query(query).set('cookie', await as(member));
    expect(res.status).toBe(200);
    return res.body as { summary: { total: number; overdue: number } };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('cxc-excel-alfa');
    beta = await fixtures.createTenant('cxc-excel-beta');
    empty = await fixtures.createTenant('cxc-excel-vacia');

    const norteStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Centro' } });
    centro = await counterIn(alpha, alpha.store.id, 'cxc-excel-centro', alpha.admin);
    norte = await counterIn(alpha, norteStore.id, 'cxc-excel-norte');
    betaCounter = await counterIn(beta, beta.store.id, 'cxc-excel-beta-caja', beta.admin);

    const marta = await customerIn(alpha, 'Marta', 'Gómez');
    const clavo = await customerIn(alpha, 'Ferretería', 'El Clavo');
    const jorge = await customerIn(alpha, 'Jorge', 'Pineda');
    const carmen = await customerIn(alpha, 'Carmen', 'Ruiz');
    const ofBeta = await customerIn(beta, 'Cliente', 'de Beta');

    sales.clavo = await sellOn(centro, { units: 64, dueDate: '2026-10-02', customerId: clavo, day: '2026-09-01' });
    await db.customer.update({ where: { id: clavo }, data: { isActive: false } });
    sales.marta1 = await sellOn(centro, { units: 8, dueDate: '2026-12-12', customerId: marta, day: '2026-12-01' });
    sales.marta2 = await sellOn(norte, { units: 12, dueDate: '2027-01-02', customerId: marta, paid: 30_000, day: '2026-12-20' });
    sales.marta3 = await sellOn(centro, { units: 5, dueDate: '2027-01-20', customerId: marta, day: '2026-12-22' });
    sales.sinCliente = await sellOn(centro, { units: 18, dueDate: '2026-12-18', customerId: null });
    sales.jorge = await sellOn(centro, { units: 3, dueDate: '2027-02-01', customerId: jorge });
    await db.sale.update({ where: { id: sales.jorge }, data: { dueDate: null } });
    sales.beta = await sellOn(betaCounter, { units: 777, dueDate: '2026-12-20', customerId: ofBeta });

    const carmenBalance = await db.customerOpeningBalance.create({
      data: {
        organizationId: alpha.organization.id,
        customerId: carmen,
        storeId: norteStore.id,
        amount: 150_000,
        dueDate: day('2027-01-15'),
        createdById: alpha.owner.id,
      },
    });
    await db.salePayment.create({
      data: { customerOpeningBalanceId: carmenBalance.id, paymentMethodId: norte.cashId, shiftId: norte.shiftId, amount: 50_000 },
    });
    const deletedBalance = await db.customerOpeningBalance.create({
      data: {
        organizationId: alpha.organization.id,
        customerId: carmen,
        storeId: norteStore.id,
        amount: 99_000,
        dueDate: day('2026-11-01'),
        createdById: alpha.owner.id,
        isDeleted: true,
        deletedAt: new Date(),
      },
    });
    expect(deletedBalance.isDeleted).toBe(true);

    const paidOff = await sellOn(centro, { units: 2, dueDate: '2026-12-01', customerId: marta });
    await db.salePayment.create({
      data: { saleId: paidOff, paymentMethodId: centro.cashId, shiftId: centro.shiftId, amount: 20_000 },
    });
    const cancelled = await sellOn(centro, { units: 50, dueDate: '2026-12-02', customerId: marta });
    await db.sale.update({ where: { id: cancelled }, data: { status: 'CANCELLED', cancelledAt: new Date() } });

    for (const [key, id] of Object.entries(sales)) {
      numbers[key as keyof typeof sales] = (await db.sale.findUniqueOrThrow({ where: { id } })).saleNumber;
    }
  }, 150_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('entrega un .xlsx con una fila por venta o saldo inicial con saldo y las cifras exactas', async () => {
    const res = await download(alpha.owner);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers['content-disposition']).toBe('attachment; filename="cuentas-por-cobrar-28-dic-2026.xlsx"');

    const { headers, rows } = await openSheet(res.body);
    expect(headers).toEqual(['Cliente', 'Tipo', 'Número', 'Tienda', 'Vencimiento', 'Total', 'Abonado', 'Saldo', 'Vencido']);
    expect(rows.map(simple)).toEqual([
      ['Ferretería El Clavo', 'Venta', 'Centro', day('2026-10-02'), 640_000, 0, 640_000, 640_000],
      ['Marta Gómez', 'Venta', 'Centro', day('2026-12-12'), 80_000, 0, 80_000, 80_000],
      ['Marta Gómez', 'Venta', 'Norte', day('2027-01-02'), 120_000, 30_000, 90_000, 0],
      ['Marta Gómez', 'Venta', 'Centro', day('2027-01-20'), 50_000, 0, 50_000, 0],
      ['Sin cliente', 'Venta', 'Centro', day('2026-12-18'), 180_000, 0, 180_000, 180_000],
      ['Carmen Ruiz', 'Saldo inicial', 'Norte', day('2027-01-15'), 150_000, 50_000, 100_000, 0],
      ['Jorge Pineda', 'Venta', 'Centro', null, 30_000, 0, 30_000, 0],
      ['Total', null, null, null, 1_250_000, 80_000, 1_170_000, 900_000],
    ]);
    expect(rows.slice(0, 6).map((row) => row[NUMBER])).toEqual([
      numbers.clavo,
      numbers.marta1,
      numbers.marta2,
      numbers.marta3,
      numbers.sinCliente,
      null,
    ]);
    expect(rows[6]![NUMBER]).toBe(numbers.jorge);
  });

  it('los montos son números con formato de pesos y el vencimiento es una fecha de Excel', async () => {
    const { worksheet } = await openSheet((await download(alpha.owner)).body);
    const first = worksheet.getRow(HEADER_ROW + 1);

    for (const column of [6, 7, 8, 9]) {
      expect(typeof first.getCell(column).value).toBe('number');
      expect(first.getCell(column).numFmt).toBe('"$"#,##0');
    }
    expect(first.getCell(5).value).toBeInstanceOf(Date);
    expect(first.getCell(5).numFmt).toBe('dd/mm/yyyy');
  });

  it('paridad: el Total y lo vencido del archivo son las cifras de la pantalla, con y sin filtro de tienda', async () => {
    for (const query of [{}, { storeId: norte.storeId }, { storeId: centro.storeId }]) {
      const figures = await screen(alpha.owner, query);
      const { rows } = await openSheet((await download(alpha.owner, query)).body);
      const total = rows.find((row) => row[CUSTOMER] === 'Total')!;
      const lines = rows.filter((row) => row[CUSTOMER] !== 'Total');
      const sum = (column: string) => lines.reduce((acc, row) => acc + (row[column] as number), 0);

      expect(total[BALANCE]).toBe(figures.summary.total);
      expect(total[OVERDUE]).toBe(figures.summary.overdue);
      expect(sum(BALANCE)).toBe(figures.summary.total);
      expect(sum(OVERDUE)).toBe(figures.summary.overdue);
      expect(total[TOTAL]).toBe(sum(TOTAL));
      expect(total[PAID]).toBe(sum(PAID));
    }
  });

  it('el propietario filtra por tienda y el archivo trae solo esa tienda', async () => {
    const { rows } = await openSheet((await download(alpha.owner, { storeId: norte.storeId })).body);

    expect(rows.map(simple)).toEqual([
      ['Marta Gómez', 'Venta', 'Norte', day('2027-01-02'), 120_000, 30_000, 90_000, 0],
      ['Carmen Ruiz', 'Saldo inicial', 'Norte', day('2027-01-15'), 150_000, 50_000, 100_000, 0],
      ['Total', null, null, null, 270_000, 80_000, 190_000, 0],
    ]);
  });

  it('el administrador descarga solo lo de su tienda aunque pida otra', async () => {
    const own = await openSheet((await download(alpha.admin)).body);
    const asked = await openSheet((await download(alpha.admin, { storeId: norte.storeId })).body);

    expect(own.rows.map(simple)).toEqual([
      ['Ferretería El Clavo', 'Venta', 'Centro', day('2026-10-02'), 640_000, 0, 640_000, 640_000],
      ['Marta Gómez', 'Venta', 'Centro', day('2026-12-12'), 80_000, 0, 80_000, 80_000],
      ['Marta Gómez', 'Venta', 'Centro', day('2027-01-20'), 50_000, 0, 50_000, 0],
      ['Sin cliente', 'Venta', 'Centro', day('2026-12-18'), 180_000, 0, 180_000, 180_000],
      ['Jorge Pineda', 'Venta', 'Centro', null, 30_000, 0, 30_000, 0],
      ['Total', null, null, null, 980_000, 0, 980_000, 900_000],
    ]);
    expect(asked.rows).toEqual(own.rows);
    expect((await screen(alpha.admin)).summary).toMatchObject({ total: 980_000, overdue: 900_000 });
  });

  it('el administrador de la otra tienda recibe la suya, con el saldo inicial', async () => {
    const { rows } = await openSheet((await download(norte.cashier)).body);

    expect(rows.map(simple)).toEqual([
      ['Marta Gómez', 'Venta', 'Norte', day('2027-01-02'), 120_000, 30_000, 90_000, 0],
      ['Carmen Ruiz', 'Saldo inicial', 'Norte', day('2027-01-15'), 150_000, 50_000, 100_000, 0],
      ['Total', null, null, null, 270_000, 80_000, 190_000, 0],
    ]);
  });

  it('no trae ventas pagadas, anuladas, saldos iniciales borrados ni lo de otro negocio', async () => {
    const text = JSON.stringify((await openSheet((await download(alpha.owner)).body)).rows);

    expect(text).not.toContain('7770000');
    expect(text).not.toContain('Cliente de Beta');
    expect(text).not.toContain('99000');
    expect(text).not.toContain('2026-11-01');
    expect(text).toContain('Ferretería El Clavo');
  });

  it('Beta descarga solo lo suyo y no puede pedir una tienda de Alfa', async () => {
    const { rows } = await openSheet((await download(beta.owner)).body);

    expect(rows.map(simple)).toEqual([
      ['Cliente de Beta', 'Venta', beta.store.name, day('2026-12-20'), 7_770_000, 0, 7_770_000, 7_770_000],
      ['Total', null, null, null, 7_770_000, 0, 7_770_000, 7_770_000],
    ]);
    const foreign = await download(beta.owner, { storeId: alpha.store.id });
    expect(foreign.status).toBe(404);
  });

  it('sin nada por cobrar entrega solo los encabezados y la fila Total en cero', async () => {
    const { rows } = await openSheet((await download(empty.owner)).body);

    expect(rows.map(simple)).toEqual([['Total', null, null, null, 0, 0, 0, 0]]);
  });

  it('deja report.exported en la Bitácora con el reporte y la tienda del filtro', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;

    expect((await download(alpha.owner)).status).toBe(200);
    expect((await download(alpha.owner, { storeId: norte.storeId })).status).toBe(200);

    const rows = await exportsOf(alpha.organization.id);
    expect(rows).toHaveLength(before + 2);
    expect(rows.at(-2)).toMatchObject({
      actorUserId: alpha.owner.id,
      action: 'EXPORT',
      targetType: 'report',
      storeId: null,
      newValues: { report: 'receivables.debts', filters: {} },
      metadata: { event: 'report.exported' },
    });
    expect(rows.at(-1)).toMatchObject({
      storeId: norte.storeId,
      newValues: { report: 'receivables.debts', filters: { storeId: norte.storeId } },
    });
  });

  it('la descarga del administrador queda en la Bitácora con su tienda', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;

    expect((await download(alpha.admin, { storeId: norte.storeId })).status).toBe(200);

    const rows = await exportsOf(alpha.organization.id);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      actorUserId: alpha.admin.id,
      storeId: centro.storeId,
      newValues: { report: 'receivables.debts', filters: { storeId: centro.storeId } },
    });
  });

  it('una tienda que no existe responde 404, sin archivo y sin registro', async () => {
    const before = (await exportsOf(beta.organization.id)).length;
    const res = await download(beta.owner, { storeId: randomUUID() });

    expect(res.status).toBe(404);
    expect(await exportsOf(beta.organization.id)).toHaveLength(before);
  });

  it('sin sesión responde 401', async () => {
    expect((await request(app).get(EXPORT)).status).toBe(401);
  });

  it('un reporte de otra familia sigue siendo solo del propietario', async () => {
    const res = await request(app).get('/api/v1/accounts-payable/export').set({ cookie: await as(alpha.admin) });
    expect(res.status).toBe(403);
  });

  it('el contrato describe la ruta', () => {
    const operation = contract.paths[EXPORT]?.get;

    expect(operation?.operationId).toBe('exportAccountsReceivable');
    expect(operation?.tags).toContain('Cuentas por cobrar');
  });
});
