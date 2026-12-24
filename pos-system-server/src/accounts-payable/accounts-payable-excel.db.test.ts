import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { REPORT_COLUMNS } from '@pos/core/report-columns';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW, XLSX_MEDIA_TYPE } from '../reports/report-workbook.js';

const EXPORT = '/api/v1/accounts-payable/export';
const SUMMARY = '/api/v1/accounts-payable';

const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

const HEADERS = Object.values(REPORT_COLUMNS.accountsPayable);

describe('el Excel de Cuentas por pagar por HTTP (#772)', { timeout: 60_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let methodId: string;
  let betaMethodId: string;
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const at = (value: string) => new Date(`${value}T12:00:00-05:00`);
  const utc = (value: string) => new Date(`${value}T00:00:00.000Z`);
  let counter = 0;

  const exportsOf = (organizationId: string) =>
    db.auditLog.findMany({
      where: { organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
      orderBy: { sequence: 'asc' },
    });

  const download = (cookie = owner) =>
    request(app).get(EXPORT).set({ cookie }).buffer(true).parse(binary);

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

  interface Debt {
    organizationId: string;
    supplierId: string;
    userId: string;
    method: string;
    total: number;
    purchaseDate: string;
    number?: string;
    kind?: 'PURCHASE' | 'OPENING_BALANCE';
    status?: 'PENDING' | 'RECEIVED' | 'CANCELLED';
    tracked?: boolean;
    payments?: { amount: number; date: string }[];
    discounts?: { amount: number }[];
    plan?: { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string };
  }

  const seed = async (debt: Debt) => {
    counter += 1;
    const status = debt.status ?? 'RECEIVED';
    const purchase = await db.purchase.create({
      data: {
        organizationId: debt.organizationId,
        supplierId: debt.supplierId,
        purchaseNumber: debt.number ?? `C-X${counter}`,
        total: debt.total,
        status,
        kind: debt.kind ?? 'PURCHASE',
        paymentsTracked: debt.tracked ?? true,
        purchaseDate: at(debt.purchaseDate),
        receivedDate: status === 'RECEIVED' ? at(debt.purchaseDate) : null,
        planFrequency: debt.plan?.frequency ?? null,
        planInstallment: debt.plan?.installment ?? null,
        planFirstDate: debt.plan ? utc(debt.plan.firstDate) : null,
      },
    });
    for (const payment of debt.payments ?? []) {
      await db.supplierPayment.create({
        data: {
          organizationId: debt.organizationId,
          supplierId: debt.supplierId,
          purchaseId: purchase.id,
          paymentDate: utc(payment.date),
          amount: payment.amount,
          paymentMethodId: debt.method,
          createdById: debt.userId,
        },
      });
    }
    for (const discount of debt.discounts ?? []) {
      await db.supplierDiscount.create({
        data: {
          organizationId: debt.organizationId,
          supplierId: debt.supplierId,
          purchaseId: purchase.id,
          discountDate: utc(today),
          amount: discount.amount,
          reason: 'Cajas golpeadas',
          createdById: debt.userId,
        },
      });
    }
    return purchase.id;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('cxp-excel-alfa');
    beta = await fixtures.createTenant('cxp-excel-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    methodId = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;
    betaMethodId = (await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;

    const supplier = async (tenant: Tenant, name: string, taxId: string, isActive = true) =>
      (await db.supplier.create({ data: { organizationId: tenant.organization.id, name, taxId, isActive } })).id;
    const sabana = await supplier(alpha, 'Distribuidora La Sabana', 'NIT-S1');
    const lacteos = await supplier(alpha, 'Lácteos Pradera Verde', 'NIT-S2');
    const granja = await supplier(alpha, 'Granja Alta', 'NIT-S3');
    const empaques = await supplier(alpha, 'Empaques del Valle', 'NIT-S4', false);
    const todoPagado = await supplier(alpha, 'Todo pagado', 'NIT-S5');
    const betaSupplier = await supplier(beta, 'Proveedor de Beta', 'NIT-B1');

    const base = { organizationId: alpha.organization.id, userId: alpha.owner.id, method: methodId };
    await seed({
      ...base,
      supplierId: sabana,
      number: 'C-0214',
      total: 3_400_000,
      purchaseDate: day(-12),
      payments: [{ amount: 1_000_000, date: day(-12) }],
      discounts: [{ amount: 280_000 }],
      plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: day(-3) },
    });
    await seed({
      ...base,
      supplierId: sabana,
      number: 'SALDO-0001',
      kind: 'OPENING_BALANCE',
      total: 500_000,
      purchaseDate: day(-40),
    });
    await seed({
      ...base,
      supplierId: lacteos,
      number: 'C-0230',
      total: 280_000,
      purchaseDate: day(-6),
      plan: { frequency: 'ONCE', installment: null, firstDate: day(-1) },
    });
    await seed({
      ...base,
      supplierId: granja,
      number: 'C-0231',
      total: 1_000_000,
      purchaseDate: day(-2),
      plan: { frequency: 'ONCE', installment: null, firstDate: day(30) },
    });
    await seed({
      ...base,
      supplierId: empaques,
      number: 'C-0200',
      total: 640_000,
      purchaseDate: day(-30),
      payments: [{ amount: 240_000, date: day(-30) }],
    });
    await seed({ ...base, supplierId: sabana, number: 'C-PEND', total: 900_000, purchaseDate: day(-1), status: 'PENDING' });
    await seed({ ...base, supplierId: sabana, number: 'C-VIEJA', total: 865_000, purchaseDate: day(-90), tracked: false });
    await seed({ ...base, supplierId: sabana, number: 'C-CANC', total: 333_000, purchaseDate: day(-5), status: 'CANCELLED' });
    await seed({
      ...base,
      supplierId: todoPagado,
      number: 'C-PAGADA',
      total: 50_000,
      purchaseDate: day(-4),
      payments: [{ amount: 50_000, date: day(-4) }],
    });
    await seed({
      organizationId: beta.organization.id,
      userId: beta.owner.id,
      method: betaMethodId,
      supplierId: betaSupplier,
      number: 'C-BETA',
      total: 7_777_000,
      purchaseDate: day(-3),
    });
  });

  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.supplierDiscount.deleteMany({ where: { organizationId } });
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await db.paymentMethod.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  it('entrega un .xlsx con una fila por compra o saldo inicial con saldo y las cifras exactas', async () => {
    const res = await download();

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="cuentas-por-pagar-\d{2}-[a-z]{3}-\d{4}\.xlsx"$/);

    const { headers, rows } = await openSheet(res.body);
    expect(headers).toEqual(HEADERS);
    expect(headers).toEqual([
      'Proveedor',
      'Número',
      'Fecha',
      'Total',
      'Pagado',
      'Rebajas',
      'Saldo',
      'Vencido',
      'Próxima fecha',
    ]);
    const [supplier, number, date, total, paid, discounts, balance, overdue, next] = headers as [
      string, string, string, string, string, string, string, string, string,
    ];

    const sheetRow = (row: Record<string, ExcelJS.CellValue>) => ({
      [supplier]: row[supplier],
      [number]: row[number],
      [total]: row[total],
      [paid]: row[paid],
      [discounts]: row[discounts],
      [balance]: row[balance],
      [overdue]: row[overdue],
    });
    expect(rows.map(sheetRow)).toEqual([
      {
        [supplier]: 'Distribuidora La Sabana',
        [number]: 'C-0214',
        [total]: 3_400_000,
        [paid]: 1_000_000,
        [discounts]: 280_000,
        [balance]: 2_120_000,
        [overdue]: 600_000,
      },
      {
        [supplier]: 'Distribuidora La Sabana',
        [number]: 'Saldo inicial',
        [total]: 500_000,
        [paid]: 0,
        [discounts]: 0,
        [balance]: 500_000,
        [overdue]: 0,
      },
      {
        [supplier]: 'Lácteos Pradera Verde',
        [number]: 'C-0230',
        [total]: 280_000,
        [paid]: 0,
        [discounts]: 0,
        [balance]: 280_000,
        [overdue]: 280_000,
      },
      {
        [supplier]: 'Granja Alta',
        [number]: 'C-0231',
        [total]: 1_000_000,
        [paid]: 0,
        [discounts]: 0,
        [balance]: 1_000_000,
        [overdue]: 0,
      },
      {
        [supplier]: 'Empaques del Valle',
        [number]: 'C-0200',
        [total]: 640_000,
        [paid]: 240_000,
        [discounts]: 0,
        [balance]: 400_000,
        [overdue]: 0,
      },
      {
        [supplier]: 'Total',
        [number]: null,
        [total]: 5_820_000,
        [paid]: 1_240_000,
        [discounts]: 280_000,
        [balance]: 4_300_000,
        [overdue]: 880_000,
      },
    ]);
    expect(rows.map((row) => [row[date], row[next]])).toEqual([
      [utc(day(-12)), utc(day(4))],
      [utc(day(-40)), null],
      [utc(day(-6)), null],
      [utc(day(-2)), utc(day(30))],
      [utc(day(-30)), null],
      [null, null],
    ]);
  });

  it('los montos son números y las fechas son fechas de Excel con formato', async () => {
    const { worksheet } = await openSheet((await download()).body);
    const first = HEADER_ROW + 1;

    for (const column of [4, 5, 6, 7, 8]) {
      const cell = worksheet.getRow(first).getCell(column);
      expect(typeof cell.value).toBe('number');
      expect(cell.numFmt).toBe('"$"#,##0');
    }
    for (const column of [3, 9]) {
      const cell = worksheet.getRow(first).getCell(column);
      expect(cell.value).toBeInstanceOf(Date);
      expect(cell.numFmt).toBe('dd/mm/yyyy');
    }
  });

  it('paridad: los totales del Excel son las cifras de la pantalla', async () => {
    const screen = await request(app).get(SUMMARY).set({ cookie: owner });
    const { rows, headers } = await openSheet((await download()).body);
    const [, , , totalColumn, paidColumn, discountColumn, balanceColumn, overdueColumn] = headers as string[];
    const lines = rows.filter((row) => row[headers[0]!] !== 'Total');
    const totals = rows.find((row) => row[headers[0]!] === 'Total')!;
    const sum = (column: string, source: typeof lines) =>
      source.reduce((acc, row) => acc + (row[column] as number), 0);

    expect(screen.body.total).toBe(4_300_000);
    expect(screen.body.overdue).toBe(880_000);
    expect(totals[balanceColumn!]).toBe(screen.body.total);
    expect(totals[overdueColumn!]).toBe(screen.body.overdue);
    expect(sum(balanceColumn!, lines)).toBe(screen.body.total);
    expect(sum(overdueColumn!, lines)).toBe(screen.body.overdue);
    expect(totals[totalColumn!]).toBe(sum(totalColumn!, lines));
    expect(totals[paidColumn!]).toBe(sum(paidColumn!, lines));
    expect(totals[discountColumn!]).toBe(sum(discountColumn!, lines));
    expect(lines).toHaveLength(5);
  });

  it('no trae pendientes, canceladas, sin datos de pago, pagadas ni lo de otra organización, pero sí al proveedor desactivado', async () => {
    const text = JSON.stringify((await openSheet((await download()).body)).rows);

    for (const out of ['C-PEND', 'C-CANC', 'C-VIEJA', 'C-PAGADA', 'C-BETA', 'Todo pagado']) {
      expect(text).not.toContain(out);
    }
  });

  it('Beta descarga solo lo suyo', async () => {
    const { rows, headers } = await openSheet((await download(betaOwner)).body);

    expect(rows.map((row) => [row[headers[0]!], row[headers[1]!], row[headers[6]!]])).toEqual([
      ['Proveedor de Beta', 'C-BETA', 7_777_000],
      ['Total', null, 7_777_000],
    ]);
  });

  it('deja report.exported en la Bitácora con el reporte y sin filtros', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;

    expect((await download()).status).toBe(200);

    const rows = await exportsOf(alpha.organization.id);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      actorUserId: alpha.owner.id,
      action: 'EXPORT',
      targetType: 'report',
      storeId: null,
      newValues: { report: 'payables.debts', filters: {} },
      metadata: { event: 'report.exported' },
    });
  });

  it('el administrador recibe 403 y no queda registro; sin sesión, 401', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;

    expect((await download(admin)).status).toBe(403);
    expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
    expect((await request(app).get(EXPORT)).status).toBe(401);
  });

  it('sin deudas entrega solo los encabezados y la fila Total en cero', async () => {
    const empty = await fixtures.createTenant('cxp-excel-vacia');
    const cookie = await signIn(app, empty.owner.email);
    const { rows, headers } = await openSheet((await download(cookie)).body);

    expect(rows.map((row) => [row[headers[0]!], row[headers[3]!], row[headers[6]!], row[headers[7]!]])).toEqual([
      ['Total', 0, 0, 0],
    ]);
  });

  it('el contrato describe la ruta', () => {
    const operation = contract.paths[EXPORT]?.get;

    expect(operation?.operationId).toBe('exportAccountsPayable');
    expect(operation?.tags).toContain('Cuentas por pagar');
  });
});
