import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { systemDb } from '@pos/core/db';
import { MemoryImageStorage, sweepOrphanImages } from '@pos/core/images';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const API_URL = 'https://api.example.test';
const UPLOAD = '/api/v1/payment-receipts';
const RECEIPT = '/api/v1/payment-receipts/{receiptId}';
const LOANS = '/api/v1/loans';
const LOAN = '/api/v1/loans/{id}';
const LOAN_LINKS = '/api/v1/loans/{id}/receipts';
const LOAN_LINK = '/api/v1/loans/{id}/receipts/{receiptId}';
const PAYMENTS = '/api/v1/loans/{id}/payments';
const PAYMENT = '/api/v1/loans/{id}/payments/{paymentId}';
const PAYMENT_LINKS = '/api/v1/loans/{id}/payments/{paymentId}/receipts';
const PAYMENT_LINK = '/api/v1/loans/{id}/payments/{paymentId}/receipts/{receiptId}';
const MAX_BYTES = 256 * 1024;
const HOUR = 60 * 60 * 1000;

const photo = (background = '#f4f1e8') =>
  sharp({ create: { width: 900, height: 1200, channels: 3, background } }).jpeg().toBuffer();

interface Receipt {
  id: string;
  url: string;
  createdAt: string;
}

describe('soportes de los préstamos y sus pagos por HTTP', () => {
  const storage = new MemoryImageStorage();
  const app = createApp({ apiUrl: API_URL, imageStorage: storage, maxImageUploadBytes: MAX_BYTES });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let cash: string;
  const today = businessDayKey(new Date());
  const loanDay = addDaysToBusinessDay(today, -10);
  const payDay = addDaysToBusinessDay(today, -1);

  const path = (template: string, ids: Record<string, string>) =>
    Object.entries(ids).reduce((out, [name, value]) => out.replace(`{${name}}`, value), template);

  const send = async (
    method: HttpMethod,
    template: string,
    cookie: string | null,
    { ids = {}, body, key, query }: { ids?: Record<string, string>; body?: object; key?: string; query?: object } = {},
  ) => {
    let pending = request(app)[method](path(template, ids));
    if (cookie) pending = pending.set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, template);
    return res;
  };

  const upload = async (cookie: string | null, file: Buffer, name = 'pagare.jpg') => {
    const pending = request(app).post(UPLOAD);
    if (cookie) pending.set('cookie', cookie);
    const res = await pending.attach('file', file, name);
    assertMatchesContract(contract, res, 'post', UPLOAD);
    return res;
  };

  const uploaded = async (cookie = owner) => {
    const res = await upload(cookie, await photo());
    if (res.status !== 201) throw new Error(`upload ${res.status}: ${res.text}`);
    return res.body.key as string;
  };

  const view = async (receiptUrl: string, cookie: string | null) => {
    const pending = request(app).get(new URL(receiptUrl, API_URL).pathname);
    if (cookie) pending.set('cookie', cookie);
    const res = await pending.buffer(true).parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        const bytes = Buffer.concat(chunks);
        done(null, String(stream.headers['content-type']).includes('json') ? JSON.parse(bytes.toString()) : bytes);
      });
    });
    assertMatchesContract(contract, res, 'get', RECEIPT);
    return res;
  };

  const newLoan = async (principal = 1_000_000, organizationCookie = owner) => {
    const res = await send('post', LOANS, organizationCookie, {
      body: { lender: 'Don Efraín Rojas', principal, loanDate: loanDay },
      key: randomUUID(),
    });
    if (res.status !== 201) throw new Error(`loan ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const paid = async (loanId: string, amount = 20_000, interest = 3_333) => {
    const res = await send('post', PAYMENTS, owner, {
      ids: { id: loanId },
      body: { amount, interest, paymentMethodId: cash, paymentDate: payDay },
      key: randomUUID(),
    });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return res.body.payment.id as string;
  };

  const attachLoan = (loanId: string, key: string, cookie: string | null = owner) =>
    send('post', LOAN_LINKS, cookie, { ids: { id: loanId }, body: { key } });
  const detachLoan = (loanId: string, receiptId: string, cookie: string | null = owner) =>
    send('delete', LOAN_LINK, cookie, { ids: { id: loanId, receiptId } });
  const attachPayment = (loanId: string, paymentId: string, key: string, cookie: string | null = owner) =>
    send('post', PAYMENT_LINKS, cookie, { ids: { id: loanId, paymentId }, body: { key } });
  const detachPayment = (loanId: string, paymentId: string, receiptId: string, cookie: string | null = owner) =>
    send('delete', PAYMENT_LINK, cookie, { ids: { id: loanId, paymentId, receiptId } });

  const detail = async (loanId: string) => (await send('get', LOAN, owner, { ids: { id: loanId } })).body as {
    receipts: Receipt[];
    payments: { id: string; receipts: Receipt[] }[];
  };
  const loanReceipts = async (loanId: string) => (await detail(loanId)).receipts;
  const paymentReceipts = async (loanId: string, paymentId: string) =>
    (await detail(loanId)).payments.find((row) => row.id === paymentId)?.receipts ?? [];

  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('prestamo-soporte-alfa');
    beta = await fixtures.createTenant('prestamo-soporte-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Efectivo', type: 'CASH' } })).id;
  });

  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.paymentReceiptLink.deleteMany({ where: { organizationId } });
    await db.paymentReceipt.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  it('el préstamo se guarda sin foto; después se sube el pagaré, se asocia y el propietario lo vuelve a ver', async () => {
    const loanId = await newLoan();
    expect(await loanReceipts(loanId)).toEqual([]);

    const key = await uploaded();
    expect(key).toMatch(new RegExp(`^${alpha.organization.id}/payment-receipts/[0-9a-f-]{36}\\.webp$`));
    const linked = await attachLoan(loanId, key);

    expect(linked.status).toBe(201);
    const [receipt] = linked.body.receipts as Receipt[];
    expect(linked.body.receipts).toHaveLength(1);
    expect(receipt?.url).toBe(`${API_URL}/api/v1/payment-receipts/${receipt?.id}`);
    expect(await loanReceipts(loanId)).toEqual(linked.body.receipts);

    const image = await view(receipt?.url ?? '', owner);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/webp');
    expect(image.headers['cache-control']).toBe('private, no-store');
    expect(await sharp(image.body as Buffer).metadata()).toMatchObject({ format: 'webp', width: 900, height: 1200 });
  });

  it('pagar sin foto guarda el pago; después el recibo se asocia al pago y se vuelve a ver, sin tocar el capital', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    expect(await paymentReceipts(loanId, paymentId)).toEqual([]);

    const linked = await attachPayment(loanId, paymentId, await uploaded());

    expect(linked.status).toBe(201);
    const [receipt] = linked.body.receipts as Receipt[];
    expect(await paymentReceipts(loanId, paymentId)).toEqual(linked.body.receipts);
    expect(await loanReceipts(loanId)).toEqual([]);
    expect((await view(receipt?.url ?? '', owner)).status).toBe(200);
    const body = await detail(loanId);
    expect(body).toMatchObject({ outstanding: 1_000_000 - 16_667 });
  });

  it('asociar dos veces la misma foto no la duplica ni deja dos registros en la Bitácora', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const loanKey = await uploaded();
    const paymentKey = await uploaded();

    const first = await attachLoan(loanId, loanKey);
    const again = await attachLoan(loanId, loanKey);
    const firstPayment = await attachPayment(loanId, paymentId, paymentKey);
    const againPayment = await attachPayment(loanId, paymentId, paymentKey);

    expect([first.status, again.status, firstPayment.status, againPayment.status]).toEqual([201, 200, 201, 200]);
    expect(again.body.receipts).toEqual(first.body.receipts);
    expect(againPayment.body.receipts).toEqual(firstPayment.body.receipts);
    expect(await auditOf('loan.receipt_added', loanId)).toHaveLength(1);
    expect(await auditOf('loan_payment.receipt_added', paymentId)).toHaveLength(1);
  });

  it('un préstamo y cada pago llevan como máximo 3 soportes', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    for (let index = 0; index < 3; index++) {
      expect((await attachLoan(loanId, await uploaded())).status).toBe(201);
      expect((await attachPayment(loanId, paymentId, await uploaded())).status).toBe(201);
    }

    const fourthLoan = await attachLoan(loanId, await uploaded());
    const fourthPayment = await attachPayment(loanId, paymentId, await uploaded());

    expect(fourthLoan.status).toBe(409);
    expect(fourthLoan.body.detail).toBe('Un préstamo lleva como máximo 3 soportes');
    expect(fourthPayment.status).toBe(409);
    expect(fourthPayment.body.detail).toBe('Un pago lleva como máximo 3 soportes');
    expect(await loanReceipts(loanId)).toHaveLength(3);
    expect(await paymentReceipts(loanId, paymentId)).toHaveLength(3);
  });

  it('con dos subidas a la vez sobre 2 soportes, solo entra una, en el préstamo y en el pago', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    for (let index = 0; index < 2; index++) {
      await attachLoan(loanId, await uploaded());
      await attachPayment(loanId, paymentId, await uploaded());
    }
    const [one, two, three, four] = [await uploaded(), await uploaded(), await uploaded(), await uploaded()];

    const loanResults = await Promise.all([attachLoan(loanId, one), attachLoan(loanId, two)]);
    const paymentResults = await Promise.all([attachPayment(loanId, paymentId, three), attachPayment(loanId, paymentId, four)]);

    expect(loanResults.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(paymentResults.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await db.paymentReceiptLink.count({ where: { targetId: loanId } })).toBe(3);
    expect(await db.paymentReceiptLink.count({ where: { targetId: paymentId } })).toBe(3);
  });

  it('quitar una foto la saca, borra el archivo que nadie enlaza y queda en la Bitácora sin la imagen ni su dirección', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const loanKey = await uploaded();
    const paymentKey = await uploaded();
    const [loanReceipt] = (await attachLoan(loanId, loanKey)).body.receipts as Receipt[];
    const [paymentReceipt] = (await attachPayment(loanId, paymentId, paymentKey)).body.receipts as Receipt[];

    const removedLoan = await detachLoan(loanId, loanReceipt?.id ?? '');
    const removedPayment = await detachPayment(loanId, paymentId, paymentReceipt?.id ?? '');

    expect(removedLoan.status).toBe(200);
    expect(removedLoan.body.receipts).toEqual([]);
    expect(removedPayment.status).toBe(200);
    expect(removedPayment.body.receipts).toEqual([]);
    expect(await loanReceipts(loanId)).toEqual([]);
    expect(await paymentReceipts(loanId, paymentId)).toEqual([]);
    expect(await storage.exists(loanKey)).toBe(false);
    expect(await storage.exists(paymentKey)).toBe(false);
    expect((await view(loanReceipt?.url ?? '', owner)).status).toBe(404);
    expect((await detachLoan(loanId, loanReceipt?.id ?? '')).status).toBe(404);
    expect((await detachPayment(loanId, paymentId, paymentReceipt?.id ?? '')).status).toBe(404);

    const [addedLoan] = await auditOf('loan.receipt_added', loanId);
    const [goneLoan] = await auditOf('loan.receipt_removed', loanId);
    const [addedPayment] = await auditOf('loan_payment.receipt_added', paymentId);
    const [gonePayment] = await auditOf('loan_payment.receipt_removed', paymentId);
    expect(addedLoan?.newValues).toMatchObject({ lender: 'Don Efraín Rojas', principal: 1_000_000, receipts: 1 });
    expect(goneLoan?.oldValues).toMatchObject({ lender: 'Don Efraín Rojas', receipts: 0 });
    expect(addedPayment?.newValues).toMatchObject({ loanId, amount: 20_000, paymentDate: payDay, receipts: 1 });
    expect(gonePayment?.oldValues).toMatchObject({ loanId, amount: 20_000, paymentDate: payDay, receipts: 0 });
    const written = JSON.stringify(
      [addedLoan, goneLoan, addedPayment, gonePayment].map((row) => [row?.newValues, row?.oldValues, row?.metadata]),
    );
    for (const secret of [loanKey, paymentKey, loanReceipt?.id ?? '', paymentReceipt?.id ?? '', 'payment-receipts']) {
      expect(written).not.toContain(secret);
    }

    const bitacora = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'loan_payment.receipt_added' } });
    expect(bitacora.status).toBe(200);
    expect(bitacora.body.data[0]).toMatchObject({
      eventLabel: 'Soporte de pago de préstamo agregado',
      description: expect.stringMatching(new RegExp(`^Don Efraín Rojas · pago por \\$\\s20\\.000 del ${payDay}$`)),
    });
    const loanLog = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'loan.receipt_added' } });
    expect(loanLog.body.data[0]).toMatchObject({ eventLabel: 'Soporte de préstamo agregado' });
    const changes = (
      await send('get', '/api/v1/audit-logs/{id}', owner, { ids: { id: bitacora.body.data[0].id } })
    ).body.changes as { field: string; label: string; after: string | null }[];
    expect(changes.find((change) => change.field === 'receipts')).toMatchObject({ label: 'Soportes', after: '1' });
  });

  it('editar el pago o el préstamo conserva sus fotos; borrar el pago las oculta pero las guarda', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const loanKey = await uploaded();
    const paymentKey = await uploaded();
    const [loanReceipt] = (await attachLoan(loanId, loanKey)).body.receipts as Receipt[];
    const [paymentReceipt] = (await attachPayment(loanId, paymentId, paymentKey)).body.receipts as Receipt[];

    const editedPayment = await send('patch', PAYMENT, owner, { ids: { id: loanId, paymentId }, body: { interest: 3_000 } });
    const editedLoan = await send('patch', LOAN, owner, { ids: { id: loanId }, body: { notes: 'Para surtir diciembre' } });
    expect(editedPayment.status).toBe(200);
    expect(editedPayment.body.payment.receipts).toEqual([paymentReceipt]);
    expect(editedLoan.status).toBe(200);
    expect(await loanReceipts(loanId)).toEqual([loanReceipt]);

    expect((await send('delete', PAYMENT, owner, { ids: { id: loanId, paymentId } })).status).toBe(200);
    expect((await view(paymentReceipt?.url ?? '', owner)).status).toBe(404);
    expect((await view(loanReceipt?.url ?? '', owner)).status).toBe(200);
    expect(await db.paymentReceiptLink.count({ where: { targetId: paymentId } })).toBe(1);
    expect(await storage.exists(paymentKey)).toBe(true);
    expect((await attachPayment(loanId, paymentId, await uploaded())).status).toBe(404);
  });

  it('borrar un préstamo sin pagos oculta sus fotos, pero se guardan', async () => {
    const loanId = await newLoan();
    const key = await uploaded();
    const [receipt] = (await attachLoan(loanId, key)).body.receipts as Receipt[];

    expect((await send('delete', LOAN, owner, { ids: { id: loanId } })).status).toBe(200);

    expect((await view(receipt?.url ?? '', owner)).status).toBe(404);
    expect((await attachLoan(loanId, await uploaded())).status).toBe(404);
    expect(await db.paymentReceiptLink.count({ where: { targetId: loanId } })).toBe(1);
    expect(await storage.exists(key)).toBe(true);
  });

  it('la limpieza de imágenes huérfanas no borra los soportes de un préstamo ni de un pago, y sí uno que nadie asoció', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const loanKey = await uploaded();
    const paymentKey = await uploaded();
    await attachLoan(loanId, loanKey);
    await attachPayment(loanId, paymentId, paymentKey);
    await send('delete', PAYMENT, owner, { ids: { id: loanId, paymentId } });
    const lonelyKey = await uploaded();
    const later = new Date(Date.now() + 25 * HOUR);

    const summary = await sweepOrphanImages(systemDb, storage, { apply: true, now: later });

    expect(summary.orphans).toContain(lonelyKey);
    expect(summary.orphans).not.toContain(loanKey);
    expect(summary.orphans).not.toContain(paymentKey);
    expect(await storage.exists(loanKey)).toBe(true);
    expect(await storage.exists(paymentKey)).toBe(true);
    expect(await storage.exists(lonelyKey)).toBe(false);
  });

  it('sin sesión, un administrador y otro negocio no asocian, ven ni quitan soportes', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const loanKey = await uploaded();
    const paymentKey = await uploaded();
    const [onLoan] = (await attachLoan(loanId, loanKey)).body.receipts as Receipt[];
    const [onPayment] = (await attachPayment(loanId, paymentId, paymentKey)).body.receipts as Receipt[];
    const betaKey = await uploaded(betaOwner);

    expect((await attachLoan(loanId, loanKey, null)).status).toBe(401);
    expect((await attachLoan(loanId, loanKey, admin)).status).toBe(403);
    expect((await attachLoan(loanId, loanKey, betaOwner)).status).toBe(404);
    expect((await attachLoan(loanId, betaKey)).status).toBe(422);
    expect((await attachPayment(loanId, paymentId, paymentKey, null)).status).toBe(401);
    expect((await attachPayment(loanId, paymentId, paymentKey, admin)).status).toBe(403);
    expect((await attachPayment(loanId, paymentId, paymentKey, betaOwner)).status).toBe(404);
    expect((await attachPayment(loanId, paymentId, betaKey)).status).toBe(422);
    expect((await view(onLoan?.url ?? '', null)).status).toBe(401);
    expect((await view(onPayment?.url ?? '', admin)).status).toBe(403);
    expect((await view(onPayment?.url ?? '', betaOwner)).status).toBe(404);
    expect((await detachLoan(loanId, onLoan?.id ?? '', null)).status).toBe(401);
    expect((await detachLoan(loanId, onLoan?.id ?? '', admin)).status).toBe(403);
    expect((await detachLoan(loanId, onLoan?.id ?? '', betaOwner)).status).toBe(404);
    expect((await detachPayment(loanId, paymentId, onPayment?.id ?? '', null)).status).toBe(401);
    expect((await detachPayment(loanId, paymentId, onPayment?.id ?? '', admin)).status).toBe(403);
    expect((await detachPayment(loanId, paymentId, onPayment?.id ?? '', betaOwner)).status).toBe(404);
    expect(await loanReceipts(loanId)).toHaveLength(1);
    expect(await paymentReceipts(loanId, paymentId)).toHaveLength(1);
  });

  it('un soporte del préstamo no se quita desde un pago ni al revés, y un pago de otro préstamo responde 404', async () => {
    const loanId = await newLoan();
    const other = await newLoan();
    const paymentId = await paid(loanId);
    const [onLoan] = (await attachLoan(loanId, await uploaded())).body.receipts as Receipt[];
    const [onPayment] = (await attachPayment(loanId, paymentId, await uploaded())).body.receipts as Receipt[];

    expect((await detachPayment(loanId, paymentId, onLoan?.id ?? '')).status).toBe(404);
    expect((await detachLoan(loanId, onPayment?.id ?? '')).status).toBe(404);
    expect((await attachPayment(other, paymentId, await uploaded())).status).toBe(404);
    expect(await loanReceipts(loanId)).toHaveLength(1);
    expect(await paymentReceipts(loanId, paymentId)).toHaveLength(1);
  });

  it('una foto ya enlazada a otro destino responde 422: no se comparte entre préstamo, pago y proveedor', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);
    const supplier = (await db.supplier.create({ data: { organizationId: alpha.organization.id, name: `Proveedor ${randomUUID().slice(0, 6)}` } })).id;
    const purchase = (
      await db.purchase.create({
        data: {
          organizationId: alpha.organization.id,
          supplierId: supplier,
          purchaseNumber: `SOP-L${randomUUID().slice(0, 6)}`,
          total: 500_000,
          status: 'RECEIVED',
          paymentsTracked: true,
          purchaseDate: new Date(`${today}T00:00:00.000Z`),
          receivedDate: new Date(),
        },
      })
    ).id;
    const supplierPayment = (
      await send('post', '/api/v1/purchases/{id}/payments', owner, {
        ids: { id: purchase },
        body: { amount: 100_000, paymentMethodId: cash, paymentDate: today },
        key: randomUUID(),
      })
    ).body.payment.id as string;
    const onPayment = await uploaded();
    const onLoan = await uploaded();
    const onSupplier = await uploaded();
    await attachPayment(loanId, paymentId, onPayment);
    await attachLoan(loanId, onLoan);
    const linkSupplier = (key: string) =>
      send('post', '/api/v1/purchases/{id}/payments/{paymentId}/receipts', owner, {
        ids: { id: purchase, paymentId: supplierPayment },
        body: { key },
      });
    expect((await linkSupplier(onSupplier)).status).toBe(201);

    const crossed = [
      await attachLoan(loanId, onPayment),
      await attachPayment(loanId, paymentId, onLoan),
      await attachLoan(loanId, onSupplier),
      await attachPayment(loanId, paymentId, onSupplier),
      await linkSupplier(onLoan),
      await linkSupplier(onPayment),
    ];

    expect(crossed.map((res) => res.status)).toEqual([422, 422, 422, 422, 422, 422]);
    expect(crossed[0]?.body.detail).toBe('Esa foto ya está en otro soporte. Súbela de nuevo');
    expect(await loanReceipts(loanId)).toHaveLength(1);
    expect(await paymentReceipts(loanId, paymentId)).toHaveLength(1);
    expect(await db.paymentReceiptLink.count({ where: { targetId: { in: [loanId, paymentId, supplierPayment] } } })).toBe(3);
    await db.paymentReceiptLink.deleteMany({ where: { targetId: supplierPayment } });
  });

  it('una clave que no se subió o que no es de un soporte responde 422 y el préstamo y el pago siguen guardados', async () => {
    const loanId = await newLoan();
    const paymentId = await paid(loanId);

    const missing = await attachLoan(loanId, `${alpha.organization.id}/payment-receipts/${randomUUID()}.webp`);
    const product = await attachPayment(loanId, paymentId, `${alpha.organization.id}/products/${randomUUID()}.webp`);

    expect([missing.status, product.status]).toEqual([422, 422]);
    expect(missing.body.detail).toBe('No encontramos esa foto. Súbela de nuevo');
    expect((await detail(loanId)).payments).toHaveLength(1);
  });
});
