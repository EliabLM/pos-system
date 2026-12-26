import { randomUUID } from 'node:crypto';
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

const EXPORT = '/api/v1/loans/export';
const LOANS = '/api/v1/loans';

const binary = (res: request.Response, done: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

type Cells = Record<string, ExcelJS.CellValue>;

describe('el Excel de Préstamos por HTTP (#837)', { timeout: 60_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let cash: string;
  let betaCash: string;
  const today = businessDayKey(new Date());
  const day = (offset: number) => addDaysToBusinessDay(today, offset);
  const utc = (value: string) => new Date(`${value}T00:00:00.000Z`);

  const exportsOf = (organizationId: string) =>
    db.auditLog.findMany({
      where: { organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
      orderBy: { sequence: 'asc' },
    });

  const download = (cookie = owner) => request(app).get(EXPORT).set({ cookie }).buffer(true).parse(binary);

  const send = (method: 'post', path: string, cookie: string, body: object) =>
    request(app)[method](path).set({ cookie, 'idempotency-key': randomUUID() }).send(body);

  const open = async (body: Buffer) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(body as unknown as ArrayBuffer);
    const read = (name: string) => {
      const worksheet = workbook.getWorksheet(name)!;
      const headers = (worksheet.getRow(HEADER_ROW).values as unknown[]).slice(1) as string[];
      const rows: Cells[] = [];
      worksheet.eachRow((row, number) => {
        if (number <= HEADER_ROW) return;
        rows.push(Object.fromEntries(headers.map((header, index) => [header, row.getCell(index + 1).value])));
      });
      return { worksheet, headers, rows };
    };
    return { names: workbook.worksheets.map((sheet) => sheet.name), read };
  };

  const loan = async (cookie: string, body: object): Promise<string> => {
    const res = await send('post', LOANS, cookie, { loanDate: day(-23), principal: 1_000_000, ...body });
    expect(res.status).toBe(201);
    return res.body.id;
  };

  const LOAN_HEADERS = Object.values(REPORT_COLUMNS.loans);
  const MOVEMENT_HEADERS = Object.values(REPORT_COLUMNS.loanMovements);
  const [lender, loanDate, principal, capitalPending, owedWithInterest, overdue, nextDate, nextAmount, status] = LOAN_HEADERS as [
    string, string, string, string, string, string, string, string, string,
  ];
  const [mLender, mLoanDate, mLoanPrincipal, mDate, mType, mMethod, mAmount, mCapital, mInterest, mNotes] = MOVEMENT_HEADERS as [
    string, string, string, string, string, string, string, string, string, string,
  ];

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('pre-excel-alfa');
    beta = await fixtures.createTenant('pre-excel-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } })).id;
    betaCash = (await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Efectivo', type: 'CASH' } })).id;

    const prestamista = await loan(owner, {
      lender: 'Don Efraín Rojas',
      plan: { frequency: 'DAILY', installments: 60, installmentAmount: 20_000, firstDate: day(-22), monthlyRate: 10 },
    });
    expect(
      (
        await send('post', `${LOANS}/${prestamista}/payments`, owner, {
          amount: 400_000,
          interest: 66_660,
          paymentDate: day(-3),
          paymentMethodId: cash,
          notes: 'Veinte cuotas',
        })
      ).status,
    ).toBe(201);

    const familiar = await loan(owner, { lender: 'Tía Marta', principal: 500_000, loanDate: day(-10) });
    expect(
      (await send('post', `${LOANS}/${familiar}/discounts`, owner, { amount: 50_000, discountDate: day(-2), reason: 'Me perdonó una parte' }))
        .status,
    ).toBe(201);

    const banco = await loan(owner, { lender: 'Banco Andino', principal: 100_000, loanDate: day(-30) });
    expect(
      (await send('post', `${LOANS}/${banco}/payments`, owner, { amount: 100_000, interest: 0, paymentDate: day(-1), paymentMethodId: cash }))
        .status,
    ).toBe(201);

    const ajeno = await loan(betaOwner, { lender: 'Prestamista de Beta', principal: 7_000_000 });
    expect(
      (await send('post', `${LOANS}/${ajeno}/payments`, betaOwner, { amount: 1_000_000, interest: 0, paymentDate: day(-1), paymentMethodId: betaCash }))
        .status,
    ).toBe(201);
  });

  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('entrega un .xlsx con la hoja Préstamos y la hoja Movimientos', async () => {
    const res = await download();

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_MEDIA_TYPE);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="prestamos-\d{2}-[a-z]{3}-\d{4}\.xlsx"$/);
    const workbook = await open(res.body);
    expect(workbook.names).toEqual(['Préstamos', 'Movimientos']);
    expect(workbook.read('Préstamos').headers).toEqual(LOAN_HEADERS);
    expect(workbook.read('Movimientos').headers).toEqual(MOVEMENT_HEADERS);
  });

  it('Préstamos: capital, capital pendiente, lo que falta con intereses, vencido, próxima cuota y estado, con cifras exactas', async () => {
    const { rows, worksheet } = (await open((await download()).body)).read('Préstamos');

    expect(rows.map((row) => row[lender])).toEqual(['Don Efraín Rojas', 'Tía Marta', 'Banco Andino', 'Total']);
    const [efrain, marta, banco, total] = rows as [Cells, Cells, Cells, Cells];

    expect(efrain).toMatchObject({
      [loanDate]: utc(day(-23)),
      [principal]: 1_000_000,
      [capitalPending]: 666_660,
      [owedWithInterest]: 800_000,
      [overdue]: 40_000,
      [status]: 'Vencido',
    });
    expect(efrain[nextDate]).toBeInstanceOf(Date);
    expect(efrain[nextAmount]).toBe(20_000);

    expect(marta).toMatchObject({
      [principal]: 500_000,
      [capitalPending]: 450_000,
      [owedWithInterest]: null,
      [overdue]: null,
      [nextDate]: null,
      [nextAmount]: null,
      [status]: 'Sin plan',
    });
    expect(banco).toMatchObject({ [principal]: 100_000, [capitalPending]: 0, [status]: 'Pagado' });
    expect(total).toMatchObject({
      [principal]: 1_600_000,
      [capitalPending]: 1_116_660,
      [owedWithInterest]: 800_000,
      [overdue]: 40_000,
    });
    const cell = worksheet.getRow(HEADER_ROW + 1).getCell(LOAN_HEADERS.indexOf(principal) + 1);
    expect(cell.numFmt).toBe('"$"#,##0');
  });

  it('paridad: el total sale de las mismas cifras de la pantalla', async () => {
    const screen = await request(app).get(LOANS).set({ cookie: owner });
    const { rows } = (await open((await download()).body)).read('Préstamos');
    const total = rows.at(-1)!;
    const lines = rows.slice(0, -1);

    expect(screen.status).toBe(200);
    expect(total[capitalPending]).toBe(screen.body.summary.outstanding);
    expect(total[overdue]).toBe(screen.body.summary.overdue.amount);
    expect(lines.map((row) => row[lender])).toEqual(screen.body.data.map((item: { lender: string }) => item.lender));
    expect(lines.map((row) => row[capitalPending])).toEqual(screen.body.data.map((item: { outstanding: number }) => item.outstanding));
    expect(lines.map((row) => row[owedWithInterest] ?? null)).toEqual(
      screen.body.data.map((item: { plan: { remaining: number } | null; status: string }) =>
        item.plan && item.status === 'OPEN' ? item.plan.remaining : null,
      ),
    );
  });

  it('Movimientos: pagos, abonos y rebajas con capital e intereses, lo más reciente primero', async () => {
    const { rows } = (await open((await download()).body)).read('Movimientos');

    expect(rows).toEqual([
      { [mLender]: 'Banco Andino', [mLoanDate]: utc(day(-30)), [mLoanPrincipal]: 100_000, [mDate]: utc(day(-1)), [mType]: 'Pago', [mMethod]: 'Efectivo', [mAmount]: 100_000, [mCapital]: 100_000, [mInterest]: 0, [mNotes]: null },
      { [mLender]: 'Tía Marta', [mLoanDate]: utc(day(-10)), [mLoanPrincipal]: 500_000, [mDate]: utc(day(-2)), [mType]: 'Rebaja', [mMethod]: null, [mAmount]: 50_000, [mCapital]: 50_000, [mInterest]: 0, [mNotes]: 'Me perdonó una parte' },
      { [mLender]: 'Don Efraín Rojas', [mLoanDate]: utc(day(-23)), [mLoanPrincipal]: 1_000_000, [mDate]: utc(day(-3)), [mType]: 'Pago', [mMethod]: 'Efectivo', [mAmount]: 400_000, [mCapital]: 333_340, [mInterest]: 66_660, [mNotes]: 'Veinte cuotas' },
      { [mLender]: 'Total pagado', [mLoanDate]: null, [mLoanPrincipal]: null, [mDate]: null, [mType]: null, [mMethod]: null, [mAmount]: 500_000, [mCapital]: 433_340, [mInterest]: 66_660, [mNotes]: null },
      { [mLender]: 'Total rebajas', [mLoanDate]: null, [mLoanPrincipal]: null, [mDate]: null, [mType]: null, [mMethod]: null, [mAmount]: 50_000, [mCapital]: 50_000, [mInterest]: 0, [mNotes]: null },
    ]);

  });

  it('un abono a capital sale como Abono a capital', async () => {
    const id = await loan(owner, { lender: 'Prestamista de abonos', principal: 200_000, loanDate: day(-5) });
    const res = await send('post', `${LOANS}/${id}/prepayments`, owner, { amount: 50_000, paymentDate: day(-4), paymentMethodId: cash });
    expect(res.status).toBe(201);

    const { rows } = (await open((await download()).body)).read('Movimientos');

    expect(rows.find((row) => row[mLender] === 'Prestamista de abonos')).toMatchObject({
      [mType]: 'Abono a capital',
      [mAmount]: 50_000,
      [mCapital]: 50_000,
      [mInterest]: 0,
    });
    await db.loanPayment.deleteMany({ where: { loanId: id } });
    await db.loan.delete({ where: { id } });
  });

  it('no trae préstamos ni pagos borrados', async () => {
    const id = await loan(owner, { lender: 'Préstamo borrado', principal: 10_000 });
    expect((await request(app).delete(`${LOANS}/${id}`).set({ cookie: owner })).status).toBe(200);
    const kept = await loan(owner, { lender: 'Préstamo con pago borrado', principal: 30_000 });
    const paid = await send('post', `${LOANS}/${kept}/payments`, owner, { amount: 12_345, interest: 0, paymentDate: day(-1), paymentMethodId: cash });
    expect((await request(app).delete(`${LOANS}/${kept}/payments/${paid.body.payment.id}`).set({ cookie: owner })).status).toBe(200);

    const workbook = await open((await download()).body);

    expect(JSON.stringify(workbook.read('Préstamos').rows)).not.toContain('Préstamo borrado');
    expect(JSON.stringify(workbook.read('Movimientos').rows)).not.toContain('12345');
  });

  it('Beta descarga solo lo suyo y Alfa no ve lo de Beta', async () => {
    const mine = await open((await download(betaOwner)).body);

    expect(mine.read('Préstamos').rows.map((row) => [row[lender], row[principal], row[capitalPending]])).toEqual([
      ['Prestamista de Beta', 7_000_000, 6_000_000],
      ['Total', 7_000_000, 6_000_000],
    ]);
    expect(mine.read('Movimientos').rows.map((row) => [row[mLender], row[mAmount]])).toEqual([
      ['Prestamista de Beta', 1_000_000],
      ['Total pagado', 1_000_000],
      ['Total rebajas', 0],
    ]);
    expect(JSON.stringify((await open((await download()).body)).read('Préstamos').rows)).not.toContain('Beta');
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
      newValues: { report: 'loans.list', filters: {} },
      metadata: { event: 'report.exported' },
    });
  });

  it('el administrador recibe 403 y no queda registro; sin sesión, 401', async () => {
    const before = (await exportsOf(alpha.organization.id)).length;

    expect((await download(admin)).status).toBe(403);
    expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
    expect((await request(app).get(EXPORT)).status).toBe(401);
  });

  it('sin préstamos entrega los encabezados y la fila Total en cero', async () => {
    const empty = await fixtures.createTenant('pre-excel-vacia');
    const cookie = await signIn(app, empty.owner.email);
    const workbook = await open((await download(cookie)).body);

    expect(workbook.read('Préstamos').rows.map((row) => [row[lender], row[principal], row[capitalPending], row[overdue]])).toEqual([
      ['Total', 0, 0, 0],
    ]);
    expect(workbook.read('Movimientos').rows.map((row) => [row[mLender], row[mAmount]])).toEqual([['Total pagado', 0], ['Total rebajas', 0]]);
  });

  it('dos préstamos del mismo prestamista se distinguen por su fecha y su capital, y coinciden con la hoja Préstamos', async () => {
    const first = await loan(owner, { lender: 'Banco Gemelo', principal: 2_000_000, loanDate: day(-40) });
    const second = await loan(owner, { lender: 'Banco Gemelo', principal: 800_000, loanDate: day(-12) });
    await send('post', `${LOANS}/${first}/payments`, owner, { amount: 150_000, interest: 0, paymentDate: day(-5), paymentMethodId: cash });
    await send('post', `${LOANS}/${second}/prepayments`, owner, { amount: 90_000, paymentDate: day(-4), paymentMethodId: cash });
    await send('post', `${LOANS}/${second}/discounts`, owner, { amount: 10_000, discountDate: day(-3), reason: 'Descuento por pronto pago' });

    const workbook = await open((await download()).body);
    const mine = workbook.read('Movimientos').rows.filter((row) => row[mLender] === 'Banco Gemelo');
    const loans = workbook.read('Préstamos').rows.filter((row) => row[lender] === 'Banco Gemelo');

    expect(mine.map((row) => [row[mLoanDate], row[mLoanPrincipal], row[mType], row[mAmount]])).toEqual([
      [utc(day(-12)), 800_000, 'Rebaja', 10_000],
      [utc(day(-12)), 800_000, 'Abono a capital', 90_000],
      [utc(day(-40)), 2_000_000, 'Pago', 150_000],
    ]);
    expect(loans.map((row) => [row[loanDate], row[principal], row[capitalPending]])).toEqual([
      [utc(day(-12)), 800_000, 700_000],
      [utc(day(-40)), 2_000_000, 1_850_000],
    ]);
  });

  it('una rebaja borrada queda fuera de Movimientos y de sus totales', async () => {
    const id = await loan(owner, { lender: 'Prestamista de rebaja borrada', principal: 400_000, loanDate: day(-6) });
    const made = await send('post', `${LOANS}/${id}/discounts`, owner, { amount: 25_000, discountDate: day(-2), reason: 'Rebaja equivocada' });
    expect(made.status).toBe(201);
    const before = (await open((await download()).body)).read('Movimientos').rows.find((row) => row[mLender] === 'Total rebajas')!;
    expect((await request(app).delete(`${LOANS}/${id}/discounts/${made.body.discount.id}`).set({ cookie: owner })).status).toBe(200);

    const { rows } = (await open((await download()).body)).read('Movimientos');

    expect(JSON.stringify(rows)).not.toContain('Rebaja equivocada');
    expect(rows.find((row) => row[mLender] === 'Total rebajas')![mAmount]).toBe((before[mAmount] as number) - 25_000);
    const loans = (await open((await download()).body)).read('Préstamos').rows;
    expect(loans.find((row) => row[lender] === 'Prestamista de rebaja borrada')![capitalPending]).toBe(400_000);
  });

  it('un plan de solo intereses: el capital queda intacto y lo que falta incluye el capital al final', async () => {
    const id = await loan(owner, {
      lender: 'Prestamista solo intereses',
      principal: 10_000_000,
      loanDate: day(-21),
      plan: { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: day(-20), finalDate: day(140) },
    });
    expect((await send('post', `${LOANS}/${id}/payments`, owner, { amount: 300_000, interest: 300_000, paymentDate: day(-1), paymentMethodId: cash })).status).toBe(201);
    const screen = (await request(app).get(LOANS).set({ cookie: owner })).body.data.find((item: { id: string }) => item.id === id);

    const workbook = await open((await download()).body);
    const row = workbook.read('Préstamos').rows.find((item) => item[lender] === 'Prestamista solo intereses')!;
    const movement = workbook.read('Movimientos').rows.find((item) => item[mLender] === 'Prestamista solo intereses')!;

    expect(row).toMatchObject({
      [principal]: 10_000_000,
      [capitalPending]: 10_000_000,
      [owedWithInterest]: 11_800_000,
      [overdue]: 0,
      [status]: 'Al día',
    });
    expect(row[owedWithInterest]).toBe(screen.plan.remaining);
    expect(row[nextDate]).toEqual(utc(screen.plan.nextDue.dueDate));
    expect(row[nextAmount]).toBe(300_000);
    expect(movement).toMatchObject({ [mAmount]: 300_000, [mCapital]: 0, [mInterest]: 300_000 });
  });

  it('el contrato describe la ruta', () => {
    const operation = contract.paths[EXPORT]?.get;

    expect(operation?.operationId).toBe('exportLoans');
    expect(operation?.tags).toContain('Préstamos');
  });
});
