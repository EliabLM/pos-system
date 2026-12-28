import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REPORT_COLUMNS } from '@pos/core/report-columns';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { HEADER_ROW, XLSX_MEDIA_TYPE } from '../reports/report-workbook.js';

const WRITTEN_OFF = '/api/v1/accounts-receivable/written-off';
const EXPORT = '/api/v1/accounts-receivable/written-off/export';
const RECEIVABLE = '/api/v1/accounts-receivable';
const ACCOUNT = '/api/v1/accounts-receivable/customers/{id}';
const WITHOUT_CUSTOMER = '/api/v1/accounts-receivable/without-customer';
const SALES = '/api/v1/sales';
const SALE = '/api/v1/sales/{id}';
const NOW = new Date('2026-12-28T10:00:00-05:00');
const MARKED = new Date('2026-12-15T10:00:00-05:00');
const AFTER = new Date('2026-12-20T10:00:00-05:00');
const BEFORE = new Date('2026-12-01T10:00:00-05:00');
const HEADERS = Object.values(REPORT_COLUMNS.writtenOffReceivables);

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  shiftId: string;
}

const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

describe('ver los saldos perdidos (#912)', { timeout: 120_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let centro: Counter;
  let norte: Counter;
  let betaCounter: Counter;
  let contract: OpenApiDocument;
  const ids = {} as Record<'luis' | 'gustavo' | 'ana' | 'sinCliente' | 'norte' | 'deshecha' | 'anulada' | 'beta' | 'otraVigente', string>;
  const customers = {} as Record<'luis' | 'gustavo' | 'ana' | 'carlos' | 'beta', string>;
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
      data: { organizationId, name: `Taladro ${label}`, costPrice: 65_000, salePrice: 10_000, currentStock: 10_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Carlos ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      shiftId: opened.body.id as string,
    };
  };

  const customerIn = async (tenant: Tenant, firstName: string, lastName: string) =>
    (await db.customer.create({ data: { organizationId: tenant.organization.id, firstName, lastName, documentType: 'CC' } })).id;

  const sellOn = async (
    counter: Counter,
    { units, customerId, paid = 0, day = '2026-10-10' }: { units: number; customerId: string | null; paid?: number; day?: string },
  ) => {
    const placeholder = customerId
      ? null
      : await db.customer.create({ data: { organizationId: counter.organizationId, firstName: 'Antes', lastName: randomUUID() } });
    const res = await request(app)
      .post(SALES)
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId: customerId ?? placeholder?.id,
        status: 'CREDIT',
        dueDate: '2026-11-10',
        saleDate: `${day}T10:00:00-05:00`,
        items: [{ productId: counter.productId, quantity: units }],
        payments: paid > 0 ? [{ paymentMethodId: counter.cashId, amount: paid }] : [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    if (placeholder) await db.sale.update({ where: { id: res.body.id as string }, data: { customerId: null } });
    await db.salePayment.updateMany({ where: { saleId: res.body.id as string }, data: { createdAt: BEFORE, paymentDate: BEFORE } });
    return res.body.id as string;
  };

  const markSale = (organizationId: string, saleId: string, reason: string, markedAt = MARKED, markedById = alpha.owner.id) =>
    db.receivableWriteOff.create({ data: { organizationId, saleId, reason, markedById, markedAt } });

  const recover = (counter: Counter, target: { saleId: string } | { customerOpeningBalanceId: string }, amount: number, at = AFTER) =>
    db.salePayment.create({
      data: { ...target, paymentMethodId: counter.cashId, shiftId: counter.shiftId, amount, createdAt: at, paymentDate: at },
    });

  const get = async (path: string, member: Member, query: Record<string, string> = {}, id = '') => {
    const res = await request(app)
      .get(path.replace('{id}', id))
      .query(query)
      .set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', path);
    return res;
  };

  const list = async (member: Member, query: Record<string, string> = {}) => {
    const res = await get(WRITTEN_OFF, member, query);
    expect(res.status).toBe(200);
    return res.body as {
      store: { id: string; name: string } | null;
      summary: Record<string, number>;
      rows: Array<Record<string, unknown>>;
    };
  };

  const simple = (row: Record<string, unknown>) => [
    (row.customer as { name: string } | null)?.name ?? null,
    row.kind,
    row.number,
    (row.store as { name: string }).name,
    row.reason,
    row.lost,
    row.recovered,
    row.stillLost,
  ];

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('perdidos-alfa');
    beta = await fixtures.createTenant('perdidos-beta');
    const norteStore = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Tienda Centro' } });
    centro = await counterIn(alpha, alpha.store.id, 'perdidos-centro', alpha.admin);
    norte = await counterIn(alpha, norteStore.id, 'perdidos-norte');
    betaCounter = await counterIn(beta, beta.store.id, 'perdidos-beta-caja', beta.admin);

    customers.luis = await customerIn(alpha, 'Luis', 'Herrera');
    customers.gustavo = await customerIn(alpha, 'Gustavo', 'Ríos');
    customers.ana = await customerIn(alpha, 'Ana', 'Beltrán');
    customers.carlos = await customerIn(alpha, 'Carlos', 'Mora');
    customers.beta = await customerIn(beta, 'Cliente', 'de Beta');

    ids.luis = await sellOn(centro, { units: 20, customerId: customers.luis, paid: 120_000 });
    ids.gustavo = await sellOn(centro, { units: 9, customerId: customers.gustavo, day: '2026-09-02' });
    ids.sinCliente = await sellOn(centro, { units: 4, customerId: null });
    ids.norte = await sellOn(norte, { units: 7, customerId: customers.carlos });
    ids.deshecha = await sellOn(centro, { units: 3, customerId: customers.carlos });
    ids.anulada = await sellOn(centro, { units: 5, customerId: customers.carlos });
    ids.otraVigente = await sellOn(centro, { units: 6, customerId: customers.luis });
    ids.beta = await sellOn(betaCounter, { units: 77, customerId: customers.beta });

    await markSale(alpha.organization.id, ids.luis, 'Se fue de la ciudad y no contesta el teléfono.', MARKED);
    await markSale(alpha.organization.id, ids.gustavo, 'Murió; la familia no responde por la deuda.', new Date('2026-10-20T10:00:00-05:00'));
    await markSale(alpha.organization.id, ids.sinCliente, 'Cliente viejo sin nombre.', new Date('2026-12-10T10:00:00-05:00'));
    await markSale(alpha.organization.id, ids.norte, 'Cerró el negocio.', new Date('2026-12-01T10:00:00-05:00'));
    await db.receivableWriteOff.create({
      data: {
        organizationId: alpha.organization.id,
        saleId: ids.deshecha,
        reason: 'Me equivoqué',
        markedById: alpha.owner.id,
        markedAt: MARKED,
        undoneAt: AFTER,
        undoneById: alpha.owner.id,
      },
    });
    await markSale(alpha.organization.id, ids.anulada, 'Devolvió la mercancía', MARKED);
    await db.sale.update({ where: { id: ids.anulada }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    await markSale(beta.organization.id, ids.beta, 'Saldo de Beta', MARKED, beta.owner.id);

    const ana = await db.customerOpeningBalance.create({
      data: {
        organizationId: alpha.organization.id,
        customerId: customers.ana,
        storeId: norteStore.id,
        amount: 140_000,
        dueDate: new Date('2026-09-15T00:00:00.000Z'),
        createdById: alpha.owner.id,
      },
    });
    ids.ana = ana.id;
    await db.salePayment.create({
      data: { customerOpeningBalanceId: ana.id, paymentMethodId: norte.cashId, shiftId: norte.shiftId, amount: 20_000, createdAt: new Date('2026-10-01T10:00:00-05:00'), paymentDate: new Date('2026-10-01T10:00:00-05:00') },
    });
    await db.receivableWriteOff.create({
      data: {
        organizationId: alpha.organization.id,
        customerOpeningBalanceId: ana.id,
        reason: 'Se mudó; dejó de pagar en septiembre.',
        markedById: alpha.owner.id,
        markedAt: new Date('2026-11-03T10:00:00-05:00'),
      },
    });
    await recover(norte, { customerOpeningBalanceId: ana.id }, 20_000, AFTER);
    await db.salePayment.create({
      data: { customerOpeningBalanceId: ana.id, paymentMethodId: norte.cashId, shiftId: norte.shiftId, amount: 5_000, createdAt: AFTER, paymentDate: AFTER, isDeleted: true, deletedAt: AFTER },
    });
  }, 180_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  describe('la lista de Perdidos', () => {
    it('trae cliente, venta o saldo inicial, fecha, motivo, monto perdido y lo recuperado, lo más reciente primero', async () => {
      const { rows } = await list(alpha.owner);

      expect(rows.map(simple)).toEqual([
        ['Luis Herrera', 'SALE', expect.stringMatching(/-\d+$/), 'Tienda Centro', 'Se fue de la ciudad y no contesta el teléfono.', 80_000, 0, 80_000],
        [null, 'SALE', expect.stringMatching(/-\d+$/), 'Tienda Centro', 'Cliente viejo sin nombre.', 40_000, 0, 40_000],
        ['Carlos Mora', 'SALE', expect.stringMatching(/-\d+$/), 'Tienda Norte', 'Cerró el negocio.', 70_000, 0, 70_000],
        ['Ana Beltrán', 'OPENING_BALANCE', null, 'Tienda Norte', 'Se mudó; dejó de pagar en septiembre.', 120_000, 20_000, 100_000],
        ['Gustavo Ríos', 'SALE', expect.stringMatching(/-\d+$/), 'Tienda Centro', 'Murió; la familia no responde por la deuda.', 90_000, 0, 90_000],
      ]);
      expect(rows[0]).toMatchObject({
        id: ids.luis,
        dueDate: '2026-11-10',
        markedAt: MARKED.toISOString(),
        markedBy: { id: alpha.owner.id },
        customer: { id: customers.luis },
      });
      expect(rows[3]).toMatchObject({ id: ids.ana, dueDate: '2026-09-15', markedAt: '2026-11-03T15:00:00.000Z' });
    });

    it('las tarjetas suman lo perdido, lo recuperado y lo que sigue perdido con las mismas filas', async () => {
      const { summary, rows } = await list(alpha.owner);

      expect(summary).toEqual({ count: 5, salesCount: 4, openingBalancesCount: 1, lost: 400_000, recovered: 20_000, stillLost: 380_000 });
      expect(rows.reduce((sum, row) => sum + (row.lost as number), 0)).toBe(summary.lost);
      expect(rows.reduce((sum, row) => sum + (row.recovered as number), 0)).toBe(summary.recovered);
    });

    it('no trae una marca deshecha, una venta anulada, un abono borrado ni lo de otro negocio', async () => {
      const text = JSON.stringify((await list(alpha.owner)).rows);

      expect(text).not.toContain(ids.deshecha);
      expect(text).not.toContain(ids.anulada);
      expect(text).not.toContain('Me equivoqué');
      expect(text).not.toContain('Saldo de Beta');
      expect(text).not.toContain('Cliente de Beta');
    });

    it('un abono que entró antes de la marca no es lo recuperado y lo que se paga después sí', async () => {
      await recover(centro, { saleId: ids.gustavo }, 30_000);

      const { rows, summary } = await list(alpha.owner);

      expect(rows.find((row) => row.id === ids.gustavo)).toMatchObject({ lost: 90_000, recovered: 30_000, stillLost: 60_000 });
      expect(summary).toMatchObject({ lost: 400_000, recovered: 50_000, stillLost: 350_000 });
      await db.salePayment.deleteMany({ where: { saleId: ids.gustavo, amount: 30_000 } });
    });

    it('el propietario filtra por tienda; las tarjetas son de esa tienda', async () => {
      const res = await list(alpha.owner, { storeId: norte.storeId });

      expect(res.store).toEqual({ id: norte.storeId, name: 'Tienda Norte' });
      expect(res.rows.map(simple).map((row) => row[0])).toEqual(['Carlos Mora', 'Ana Beltrán']);
      expect(res.summary).toEqual({ count: 2, salesCount: 1, openingBalancesCount: 1, lost: 190_000, recovered: 20_000, stillLost: 170_000 });
    });

    it('busca por nombre sin tildes pero las tarjetas no cambian', async () => {
      const res = await list(alpha.owner, { search: 'rios' });

      expect(res.rows.map((row) => (row.customer as { name: string }).name)).toEqual(['Gustavo Ríos']);
      expect(res.summary.count).toBe(5);
    });

    it('el administrador ve los de su tienda y siempre su tienda, aunque pida otra', async () => {
      const own = await list(alpha.admin);
      const asked = await list(alpha.admin, { storeId: norte.storeId });

      expect(own.store).toEqual({ id: centro.storeId, name: 'Tienda Centro' });
      expect(own.rows.map(simple).map((row) => row[0])).toEqual(['Luis Herrera', null, 'Gustavo Ríos']);
      expect(own.summary).toEqual({ count: 3, salesCount: 3, openingBalancesCount: 0, lost: 210_000, recovered: 0, stillLost: 210_000 });
      expect(asked.rows).toEqual(own.rows);
      const north = await list(norte.cashier);
      expect(north.rows.map((row) => (row.customer as { name: string }).name)).toEqual(['Carlos Mora', 'Ana Beltrán']);
    });

    it('Beta ve solo lo suyo y no puede pedir una tienda de Alfa', async () => {
      const mine = await list(beta.owner);

      expect(mine.rows.map(simple)).toEqual([
        ['Cliente de Beta', 'SALE', expect.stringMatching(/-\d+$/), beta.store.name, 'Saldo de Beta', 770_000, 0, 770_000],
      ]);
      expect((await get(WRITTEN_OFF, beta.owner, { storeId: alpha.store.id })).status).toBe(404);
    });

    it('sin nada perdido responde vacío y en cero', async () => {
      const empty = await fixtures.createTenant('perdidos-vacia');

      const res = await list(empty.owner);

      expect(res.rows).toEqual([]);
      expect(res.summary).toEqual({ count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 });
    });

    it('sin sesión responde 401', async () => {
      expect((await request(app).get(WRITTEN_OFF)).status).toBe(401);
    });

    it('un saldo perdido sigue fuera de lo que se debe', async () => {
      const res = await get(RECEIVABLE, alpha.owner);

      expect(JSON.stringify(res.body)).not.toContain('Gustavo');
      const luis = (res.body.customers as Array<{ customer: { id: string } | null; balance: number }>).find((row) => row.customer?.id === customers.luis);
      expect(luis?.balance).toBe(60_000);
    });
  });

  describe('la cuenta del cliente', () => {
    it('muestra aparte lo perdido de Luis y deja sus deudas vivas donde estaban', async () => {
      const res = await get(ACCOUNT, alpha.owner, {}, customers.luis);

      expect(res.status).toBe(200);
      expect(res.body.summary.balance).toBe(60_000);
      expect(res.body.debts).toHaveLength(1);
      expect(res.body.writtenOff.summary).toEqual({ count: 1, salesCount: 1, openingBalancesCount: 0, lost: 80_000, recovered: 0, stillLost: 80_000 });
      expect(res.body.writtenOff.rows.map(simple)).toEqual([
        ['Luis Herrera', 'SALE', expect.stringMatching(/-\d+$/), 'Tienda Centro', 'Se fue de la ciudad y no contesta el teléfono.', 80_000, 0, 80_000],
      ]);
      expect(res.body.writtenOff.rows[0]).toMatchObject({ id: ids.luis, markedAt: MARKED.toISOString() });
    });

    it('incluye un saldo inicial perdido con lo recuperado', async () => {
      const res = await get(ACCOUNT, alpha.owner, {}, customers.ana);

      expect(res.body.writtenOff.summary).toEqual({ count: 1, salesCount: 0, openingBalancesCount: 1, lost: 120_000, recovered: 20_000, stillLost: 100_000 });
      expect(res.body.summary.balance).toBe(0);
    });

    it('la sección de Carlos trae su marca vigente y la de un cliente sin deudas viene vacía', async () => {
      const res = await get(ACCOUNT, alpha.owner, {}, customers.carlos);

      expect(res.body.writtenOff).toEqual({ summary: { count: 1, salesCount: 1, openingBalancesCount: 0, lost: 70_000, recovered: 0, stillLost: 70_000 }, rows: expect.any(Array) });
      const none = await customerIn(alpha, 'Sin', 'Deudas');
      const empty = await get(ACCOUNT, alpha.owner, {}, none);
      expect(empty.body.writtenOff).toEqual({ summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] });
    });

    it('el administrador ve solo lo perdido de su tienda', async () => {
      const res = await get(ACCOUNT, alpha.admin, {}, customers.carlos);

      expect(res.body.writtenOff.summary).toEqual({ count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 });
      const north = await get(ACCOUNT, norte.cashier, {}, customers.carlos);
      expect(north.body.writtenOff.summary.lost).toBe(70_000);
    });

    it('la cuenta Sin cliente también muestra lo perdido', async () => {
      const res = await get(WITHOUT_CUSTOMER, alpha.owner);

      expect(res.body.writtenOff.summary).toEqual({ count: 1, salesCount: 1, openingBalancesCount: 0, lost: 40_000, recovered: 0, stillLost: 40_000 });
      expect(res.body.writtenOff.rows[0]).toMatchObject({ id: ids.sinCliente, customer: null });
    });

    it('otro negocio no ve la cuenta de Alfa', async () => {
      expect((await get(ACCOUNT, beta.owner, {}, customers.luis)).status).toBe(404);
    });
  });

  describe('Ventas', () => {
    it('la lista marca la venta con el monto perdido y desde cuándo, y ya no la muestra vencida', async () => {
      const res = await get(SALES, alpha.owner, { limit: '50' });
      const rows = res.body.data as Array<{ id: string; overdue: boolean; balance: number; writeOff: { lost: number; markedAt: string } | null }>;

      expect(rows.find((sale) => sale.id === ids.luis)).toMatchObject({
        overdue: false,
        writeOff: { lost: 80_000, markedAt: MARKED.toISOString() },
      });
      expect(rows.find((sale) => sale.id === ids.otraVigente)).toMatchObject({ overdue: true, writeOff: null });
      expect(rows.find((sale) => sale.id === ids.deshecha)).toMatchObject({ writeOff: null });
      expect(rows.find((sale) => sale.id === ids.anulada)).toMatchObject({ writeOff: null });
    });

    it('el filtro Vencidas no las trae ni las suma', async () => {
      const res = await get(SALES, alpha.owner, { status: 'OVERDUE', limit: '50' });
      const found = (res.body.data as Array<{ id: string }>).map((sale) => sale.id);

      expect(found).not.toContain(ids.luis);
      expect(found).toContain(ids.otraVigente);
    });

    it('el detalle dice cuándo, por qué y cuánto, y no está vencida', async () => {
      const res = await get(SALE, alpha.owner, {}, ids.luis);

      expect(res.body).toMatchObject({
        overdue: false,
        balance: 80_000,
        writeOff: {
          lost: 80_000,
          recovered: 0,
          stillLost: 80_000,
          reason: 'Se fue de la ciudad y no contesta el teléfono.',
          markedAt: MARKED.toISOString(),
          markedBy: { id: alpha.owner.id },
        },
      });
    });

    it('el administrador de su tienda ve la marca en la lista', async () => {
      const res = await get(SALES, alpha.admin, { limit: '50' });
      const sale = (res.body.data as Array<{ id: string; writeOff: unknown }>).find((row) => row.id === ids.luis);

      expect(sale?.writeOff).toMatchObject({ lost: 80_000 });
    });
  });

  describe('el Excel de Perdidos', () => {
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
      return { headers, rows };
    };

    const [CUSTOMER, TYPE, NUMBER, STORE, DATE, REASON, LOST, RECOVERED] = HEADERS as [
      string, string, string, string, string, string, string, string,
    ];

    it('trae los mismos datos que la lista, más una fila Total', async () => {
      const res = await download(alpha.owner);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain(XLSX_MEDIA_TYPE);
      expect(res.headers['content-disposition']).toContain('saldos-perdidos-28-dic-2026.xlsx');
      const { headers, rows } = await openSheet(res.body);
      const screen = await list(alpha.owner);

      expect(headers).toEqual(HEADERS);
      expect(rows.slice(0, -1).map((row) => [row[CUSTOMER] === 'Sin cliente' ? null : row[CUSTOMER], row[TYPE] === 'Venta' ? 'SALE' : 'OPENING_BALANCE', row[STORE], row[REASON], row[LOST], row[RECOVERED]])).toEqual(
        screen.rows.map((row) => [(row.customer as { name: string } | null)?.name ?? null, row.kind, (row.store as { name: string }).name, row.reason, row.lost, row.recovered]),
      );
      expect(rows.slice(0, -1).map((row) => row[NUMBER])).toEqual(screen.rows.map((row) => row.number));
      expect(rows.at(-1)).toMatchObject({ [CUSTOMER]: 'Total', [LOST]: screen.summary.lost, [RECOVERED]: screen.summary.recovered });
      expect(rows[0]![DATE]).toEqual(new Date('2026-12-15T00:00:00.000Z'));
    });

    it('el administrador descarga solo lo de su tienda aunque pida otra', async () => {
      const own = await openSheet((await download(alpha.admin)).body);
      const asked = await openSheet((await download(alpha.admin, { storeId: norte.storeId })).body);

      expect(own.rows.map((row) => row[CUSTOMER])).toEqual(['Luis Herrera', 'Sin cliente', 'Gustavo Ríos', 'Total']);
      expect(asked.rows).toEqual(own.rows);
    });

    it('el propietario filtra por tienda y Beta no puede pedir la de Alfa', async () => {
      const north = await openSheet((await download(alpha.owner, { storeId: norte.storeId })).body);

      expect(north.rows.map((row) => row[CUSTOMER])).toEqual(['Carlos Mora', 'Ana Beltrán', 'Total']);
      expect((await download(beta.owner, { storeId: alpha.store.id })).status).toBe(404);
    });

    it('deja report.exported en la Bitácora con el reporte de perdidos', async () => {
      await download(alpha.owner, { storeId: norte.storeId });

      const rows = await db.auditLog.findMany({
        where: { organizationId: alpha.organization.id, metadata: { path: ['event'], equals: 'report.exported' } },
        orderBy: { sequence: 'asc' },
      });
      expect(rows.at(-1)).toMatchObject({
        actorUserId: alpha.owner.id,
        storeId: norte.storeId,
        newValues: { report: 'receivables.written_off', filters: { storeId: norte.storeId } },
      });
    });

    it('sin sesión responde 401', async () => {
      expect((await request(app).get(EXPORT)).status).toBe(401);
    });

    it('el contrato describe las dos rutas', () => {
      expect(contract.paths[WRITTEN_OFF]?.get?.operationId).toBe('getWrittenOffReceivables');
      expect(contract.paths[EXPORT]?.get?.operationId).toBe('exportWrittenOffReceivables');
    });
  });
});
