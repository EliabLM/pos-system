import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPORT_COLUMNS } from '@pos/core/report-columns';
import type { ExcelReport } from '@pos/core/report-export';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW, XLSX_MEDIA_TYPE } from './report-workbook.js';

const REPORTS = '/api/v1/reports';
const RANGE = { from: '2026-11-01', to: '2026-11-15' };

interface Case {
  report: ExcelReport;
  path: string;
  group: keyof typeof REPORT_COLUMNS;
  query: Record<string, string>;
  without?: string[];
  noStore?: true;
}

const CASES: Case[] = [
  { report: 'sales.detailed', path: 'sales/detailed', group: 'salesDetailed', query: RANGE },
  {
    report: 'sales.by_product',
    path: 'sales/by-product',
    group: 'salesByProduct',
    query: RANGE,
    without: ['volumen', 'graduacion', 'talla', 'color'],
  },
  { report: 'sales.by_category', path: 'sales/by-category', group: 'salesByCategory', query: RANGE },
  { report: 'sales.by_payment_method', path: 'sales/by-payment-method', group: 'salesByPayment', query: RANGE },
  { report: 'sales.by_seller', path: 'sales/by-seller', group: 'salesBySeller', query: RANGE },
  { report: 'financial.cash_flow', path: 'financial/cash-flow', group: 'financialCashFlow', query: RANGE },
  { report: 'financial.profit_loss', path: 'financial/profit-loss', group: 'financialProfitLoss', query: RANGE },
  { report: 'financial.profitability', path: 'financial/profitability', group: 'financialProfitability', query: RANGE },
  { report: 'inventory.stock_status', path: 'inventory/stock-status', group: 'inventoryStockStatus', query: {}, noStore: true },
  { report: 'inventory.valuation', path: 'inventory/valuation', group: 'inventoryValuation', query: {}, noStore: true },
  { report: 'inventory.rotation', path: 'inventory/rotation', group: 'inventoryRotation', query: RANGE, noStore: true },
  { report: 'inventory.movements', path: 'inventory/movements', group: 'inventoryMovements', query: RANGE },
  { report: 'customers.top', path: 'customers/top', group: 'customersTop', query: RANGE },
  { report: 'customers.segments', path: 'customers/segments', group: 'customersSegments', query: RANGE },
  { report: 'customers.retention', path: 'customers/retention', group: 'customersRetention', query: RANGE },
];

const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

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

describe('el Excel de cada reporte por HTTP (#631)', { timeout: 60_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;

  const exportsOf = (organizationId: string) =>
    db.auditLog.findMany({
      where: { organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
      orderBy: { sequence: 'asc' },
    });

  const download = (path: string, query: Record<string, string>, cookie = owner) =>
    request(app).get(`${REPORTS}/${path}/export`).query(query).set({ cookie }).buffer(true).parse(binary);

  const json = async (path: string, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${path}`).query(query).set({ cookie });
    expect(res.status).toBe(200);
    return res.body;
  };

  const failRegister = async () => {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION bitacora_excel_falla() RETURNS trigger AS $$
      BEGIN
        IF NEW.metadata->>'event' = 'report.exported' THEN RAISE EXCEPTION 'la Bitácora falla'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(
      'CREATE TRIGGER bitacora_excel_falla BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION bitacora_excel_falla()',
    );
  };
  const restoreRegister = () => db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_excel_falla ON audit_logs');

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-excel');
    beta = await fixtures.createTenant('beta-excel');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const seed = async (tenant: Tenant, prefix: string) => {
      const organizationId = tenant.organization.id;
      const seller = await db.seller.create({ data: { organizationId, name: `${prefix} Ana` } });
      const cash = await db.paymentMethod.create({ data: { organizationId, name: `${prefix} Efectivo`, type: 'CASH' } });
      const category = await db.category.create({ data: { organizationId, name: `${prefix} Bebidas` } });
      const brand = await db.brand.create({ data: { organizationId, name: `${prefix} Marca` } });
      const unit = await db.unitMeasure.create({ data: { organizationId, name: `${prefix} Unidad`, abbreviation: 'und' } });
      const product = async (name: string, costPrice: number, salePrice: number, stock: number) =>
        db.product.create({
          data: {
            organizationId,
            name: `${prefix} ${name}`,
            sku: `${prefix}-${name}`,
            categoryId: category.id,
            brandId: brand.id,
            unitMeasureId: unit.id,
            costPrice,
            salePrice,
            currentStock: stock,
            minStock: 10,
          },
        });
      const beer = await product('Cerveza', 400, 1_000, 100);
      const bread = await product('Pan', 100, 500, 4);
      const customers = [
        await db.customer.create({ data: { organizationId, firstName: `${prefix} Clara`, lastName: 'Gómez', email: 'clara@ejemplo.co' } }),
        await db.customer.create({ data: { organizationId, firstName: `${prefix} Luis`, lastName: 'Pérez' } }),
      ];
      const register = await db.cashRegister.create({ data: { organizationId, storeId: tenant.store.id, name: `${prefix} Caja` } });
      const shift = await db.cashShift.create({
        data: { organizationId, cashRegisterId: register.id, openedById: tenant.admin.id, base: 0 },
      });
      let n = 0;
      const sell = async (at: string, customerIndex: number, lines: Array<[typeof beer, number]>) => {
        const total = lines.reduce((sum, [item, quantity]) => sum + quantity * Number(item.salePrice), 0);
        await db.sale.create({
          data: {
            organizationId,
            storeId: tenant.store.id,
            shiftId: shift.id,
            userId: tenant.admin.id,
            sellerId: seller.id,
            customerId: customers[customerIndex]!.id,
            saleNumber: `${prefix}-${++n}`,
            subtotal: total,
            total,
            status: 'PAID',
            saleDate: new Date(at),
            saleItems: {
              create: lines.map(([item, quantity]) => ({
                productId: item.id,
                quantity,
                unitPrice: item.salePrice,
                unitCost: item.costPrice,
                subtotal: quantity * Number(item.salePrice),
              })),
            },
            salePayments: {
              create: [{ paymentMethodId: cash.id, shiftId: shift.id, amount: total, paymentDate: new Date(at) }],
            },
          },
        });
      };
      await sell('2026-11-02T10:00:00-05:00', 0, [[beer, 3]]);
      await sell('2026-11-03T11:00:00-05:00', 0, [[beer, 1], [bread, 2]]);
      await sell('2026-11-09T15:00:00-05:00', 1, [[bread, 1]]);
      await db.stockMovement.create({
        data: {
          organizationId,
          productId: beer.id,
          storeId: tenant.store.id,
          type: 'IN',
          quantity: 20,
          previousStock: 80,
          newStock: 100,
          reason: 'Compra',
          userId: tenant.owner.id,
          createdAt: new Date('2026-11-04T09:00:00-05:00'),
        },
      });
      const rent = await db.expenseCategory.create({ data: { organizationId, name: `${prefix} Arriendo` } });
      await db.expense.create({
        data: {
          organizationId,
          expenseDate: new Date('2026-11-05T00:00:00.000Z'),
          categoryId: rent.id,
          amount: 700,
          paymentMethodId: cash.id,
          storeId: tenant.store.id,
          createdById: tenant.owner.id,
        },
      });
      const supplier = await db.supplier.create({ data: { organizationId, name: `${prefix} Proveedor` } });
      const purchase = await db.purchase.create({
        data: { organizationId, supplierId: supplier.id, purchaseNumber: `${prefix}-C1`, total: 900, status: 'RECEIVED' },
      });
      await db.supplierPayment.create({
        data: {
          organizationId,
          supplierId: supplier.id,
          purchaseId: purchase.id,
          paymentDate: new Date('2026-11-06T00:00:00.000Z'),
          amount: 400,
          paymentMethodId: cash.id,
          createdById: tenant.owner.id,
        },
      });
    };
    await seed(alpha, 'Alfa');
    await seed(beta, 'Beta');
  });

  afterAll(async () => {
    await restoreRegister();
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS bitacora_excel_falla()');
    await db.auditLog.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    await fixtures.cleanUp();
  });

  describe.each(CASES)('$report', ({ report, path, group, query, without, noStore }) => {
    it('devuelve un .xlsx que se abre y trae los encabezados compartidos', async () => {
      const res = await download(path, query);
      expect(res.status).toBe(200);
      assertMatchesContract(contract, res, 'get', `${REPORTS}/${path}/export`);
      expect(res.headers['content-type']).toBe(XLSX_MEDIA_TYPE);
      expect(res.headers['content-disposition']).toMatch(/^attachment; filename="[a-z-]+-[0-9_-]+\.xlsx"$/);
      expect(res.headers['cache-control']).toBe('no-store');

      const { headers, rows, worksheet } = await openSheet(res.body as Buffer);
      const expected = Object.entries(REPORT_COLUMNS[group])
        .filter(([key]) => !without?.includes(key))
        .map(([, header]) => header);
      expect(headers).toEqual(expected);
      expect(String(worksheet.getRow(1).getCell(1).value)).toMatch(/^Generado: /);
      expect(rows.length).toBeGreaterThan(0);
    });

    it('deja report.exported con el reporte y los filtros', async () => {
      const before = (await exportsOf(alpha.organization.id)).length;
      const filters = noStore ? query : { ...query, storeId: alpha.store.id };
      const res = await download(path, filters);
      expect(res.status).toBe(200);
      const rows = await exportsOf(alpha.organization.id);
      expect(rows).toHaveLength(before + 1);
      expect(rows.at(-1)).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'EXPORT',
        targetType: 'report',
        storeId: noStore ? null : alpha.store.id,
        newValues: { report, filters },
        metadata: { event: 'report.exported' },
      });
    });

    it('el administrador recibe 403 y no queda registro', async () => {
      const before = (await exportsOf(alpha.organization.id)).length;
      const res = await download(path, query, admin);
      expect(res.status).toBe(403);
      expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
    });
  });

  it('sin sesión recibe 401', async () => {
    const res = await request(app).get(`${REPORTS}/sales/by-seller/export`).query(RANGE);
    expect(res.status).toBe(401);
  });

  it('si el registro falla, no hay archivo', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;
    await failRegister();
    try {
      for (const { path, query } of [CASES[1]!, CASES[8]!]) {
        const res = await download(path, query);
        expect(res.status).toBe(500);
        expect(res.headers['content-type']).not.toBe(XLSX_MEDIA_TYPE);
      }
    } finally {
      await restoreRegister();
    }
    expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
  });

  it('rechaza sin registrar un rango que falta, al revés o una tienda ajena', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;
    expect((await download('sales/by-seller', {})).status).toBe(422);
    expect((await download('sales/by-seller', { from: '2026-11-15', to: '2026-11-01' })).status).toBe(422);
    expect((await download('sales/by-seller', { ...RANGE, storeId: beta.store.id })).status).toBe(404);
    expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
  });

  it('acepta los filtros del reporte y los deja en la Bitácora', async () => {
    const product = await db.product.findFirstOrThrow({ where: { organizationId: alpha.organization.id, name: 'Alfa Cerveza' } });
    const res = await download('inventory/stock-status', { productId: product.id, lowStock: 'false' });
    expect(res.status).toBe(200);
    const { rows } = await openSheet(res.body as Buffer);
    expect(rows.map((row) => row['Producto'])).toEqual(['Alfa Cerveza']);
    expect((await exportsOf(alpha.organization.id)).at(-1)?.newValues).toMatchObject({
      report: 'inventory.stock_status',
      filters: { productId: product.id, lowStock: false },
    });
  });

  it('otra organización no ve datos ajenos en el archivo ni en la Bitácora', async () => {
    const betaFile = await download('sales/by-product', RANGE, betaOwner);
    const { rows } = await openSheet(betaFile.body as Buffer);
    const names = rows.map((row) => String(row['Producto']));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.startsWith('Beta '))).toBe(true);

    for (const { path, query } of CASES) {
      const res = await download(path, query, betaOwner);
      const text = JSON.stringify((await openSheet(res.body as Buffer)).rows);
      expect(text).not.toContain('Alfa');
    }
    const betaLog = await exportsOf(beta.organization.id);
    expect(betaLog.length).toBeGreaterThan(0);
    expect(betaLog.every((row) => row.actorUserId === beta.owner.id)).toBe(true);
  });

  describe('paridad con el reporte en JSON', () => {
    const num = (value: ExcelJS.CellValue) => Number(value);

    it('entradas y salidas de dinero: gastos, pagos a proveedores, salidas y neto', async () => {
      const { summary, data } = await json('financial/cash-flow', RANGE);
      const { rows, headers } = await openSheet((await download('financial/cash-flow', RANGE)).body as Buffer);
      expect(headers).toEqual([
        'Período',
        'Entradas',
        'Préstamos recibidos',
        'Gastos',
        'Pagos a proveedores',
        'Pagos de préstamos',
        'Salidas',
        'Neto',
      ]);
      expect(summary).toMatchObject({ expenseOutflows: 700, supplierPaymentOutflows: 400, cashOutflows: 1_100 });
      data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ 'Período': item.period });
        expect(num(rows[index]!['Entradas'])).toBe(item.inflows);
        expect(num(rows[index]!['Gastos'])).toBe(item.expenseOutflows);
        expect(num(rows[index]!['Pagos a proveedores'])).toBe(item.supplierPaymentOutflows);
        expect(num(rows[index]!['Préstamos recibidos'])).toBe(item.loanInflows);
        expect(num(rows[index]!['Pagos de préstamos'])).toBe(item.loanPaymentOutflows);
        expect(num(rows[index]!['Salidas'])).toBe(item.outflows);
        expect(num(rows[index]!['Neto'])).toBe(item.net);
      });
      const total = rows[data.length]!;
      expect(total).toMatchObject({ 'Período': 'Total' });
      expect(num(total['Gastos'])).toBe(700);
      expect(num(total['Pagos a proveedores'])).toBe(400);
      expect(num(total['Salidas'])).toBe(summary.cashOutflows);
      expect(num(total['Neto'])).toBe(summary.netCashFlow);
    });

    it('ventas por producto', async () => {
      const { data } = await json('sales/by-product', RANGE);
      const { rows } = await openSheet((await download('sales/by-product', RANGE)).body as Buffer);
      expect(rows).toHaveLength(data.length);
      data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ Producto: item.productName });
        expect(num(rows[index]!['Cantidad'])).toBe(item.quantity);
        expect(num(rows[index]!['Ingresos'])).toBe(item.revenue);
        expect(num(rows[index]!['Ganancia'])).toBe(item.profit);
        expect(num(rows[index]!['Margen'])).toBe(item.profitMargin);
      });
    });

    it('estado de resultados: los periodos, el total y los gastos por categoría', async () => {
      const body = await json('financial/profit-loss', RANGE);
      const { rows } = await openSheet((await download('financial/profit-loss', RANGE)).body as Buffer);
      body.data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ 'Período': item.period });
        expect(num(rows[index]!['Ingresos'])).toBe(item.revenue);
        expect(num(rows[index]!['Costo'])).toBe(item.cogs);
        expect(num(rows[index]!['Intereses y otros cobros'])).toBe(item.loanInterest);
        expect(num(rows[index]!['Ganancia Neta'])).toBe(item.netProfit);
      });
      const total = rows[body.data.length]!;
      expect(total['Período']).toBe('Total');
      expect(num(total['Ingresos'])).toBe(body.summary.totalRevenue);
      expect(num(total['Ganancia Neta'])).toBe(body.summary.netProfit);
      expect(num(total['Gastos de operación'])).toBe(body.summary.operatingExpenses);
      expect(rows.at(-1)).toMatchObject({ 'Período': 'Gastos: Alfa Arriendo' });
      expect(num(rows.at(-1)!['Gastos de operación'])).toBe(700);
    });

    it('estado del inventario', async () => {
      const body = await json('inventory/stock-status', {});
      const { rows } = await openSheet((await download('inventory/stock-status', {})).body as Buffer);
      expect(rows).toHaveLength(body.data.length);
      body.data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ Producto: item.productName, SKU: item.sku });
        expect(num(rows[index]!['Stock actual'])).toBe(item.currentStock);
        expect(num(rows[index]!['Valor en inventario'])).toBe(item.stockValue);
      });
      expect(rows.map((row) => row['Estado'])).toContain('Bajo Stock');
    });

    it('mejores clientes', async () => {
      const { data } = await json('customers/top', RANGE);
      const { rows } = await openSheet((await download('customers/top', RANGE)).body as Buffer);
      expect(rows).toHaveLength(data.length);
      data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ Cliente: item.customerName });
        expect(num(rows[index]!['Compras'])).toBe(item.totalPurchases);
        expect(num(rows[index]!['Total Gastado'])).toBe(item.totalSpent);
      });
    });

    it('ventas por método de pago', async () => {
      const { data } = await json('sales/by-payment-method', RANGE);
      const { rows } = await openSheet((await download('sales/by-payment-method', RANGE)).body as Buffer);
      expect(rows).toHaveLength(data.length);
      data.forEach((item: Record<string, number | string>, index: number) => {
        expect(rows[index]).toMatchObject({ 'Método': item.paymentMethodName, Tipo: 'Efectivo' });
        expect(num(rows[index]!['Monto Total'])).toBe(item.totalAmount);
        expect(num(rows[index]!['Transacciones'])).toBe(item.transactionCount);
      });
    });
  });

  it('los importes salen como números con formato de pesos', async () => {
    const { worksheet } = await openSheet((await download('sales/by-seller', RANGE)).body as Buffer);
    const cell = worksheet.getRow(HEADER_ROW + 1).getCell(3);
    expect(typeof cell.value).toBe('number');
    expect(cell.numFmt).toBe('"$"#,##0');
  });
});
