import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { businessDayKey, businessDayStart } from '@pos/core/business-day';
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
const PAYMENTS = '/api/v1/purchases/{id}/payments';
const PAYMENT = '/api/v1/purchases/{id}/payments/{paymentId}';
const LINKS = '/api/v1/purchases/{id}/payments/{paymentId}/receipts';
const LINK = '/api/v1/purchases/{id}/payments/{paymentId}/receipts/{receiptId}';
const PURCHASE = '/api/v1/purchases/{id}';
const SPLIT = '/api/v1/suppliers/{id}/payments';
const PREVIEW = '/api/v1/suppliers/{id}/payment-allocation';
const MAX_BYTES = 256 * 1024;
const HOUR = 60 * 60 * 1000;

const receiptPhoto = (background = '#f4f1e8') =>
  sharp({ create: { width: 900, height: 1200, channels: 3, background } }).jpeg().toBuffer();

interface Receipt {
  id: string;
  url: string;
  createdAt: string;
}

describe('soportes de los pagos a proveedor por HTTP', () => {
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
  let transfer: string;
  let supplierId: string;
  let counter = 0;
  const today = businessDayKey(new Date());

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

  const upload = async (cookie: string | null, file: Buffer, name = 'recibo.jpg') => {
    const pending = request(app).post(UPLOAD);
    if (cookie) pending.set('cookie', cookie);
    const res = await pending.attach('file', file, name);
    assertMatchesContract(contract, res, 'post', UPLOAD);
    return res;
  };

  const uploaded = async (cookie = owner) => {
    const res = await upload(cookie, await receiptPhoto());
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

  const purchase = async (organizationId = alpha.organization.id, supplier = supplierId, total = 2_000_000) => {
    counter += 1;
    return (
      await db.purchase.create({
        data: {
          organizationId,
          supplierId: supplier,
          purchaseNumber: `SOP-T${counter}`,
          total,
          status: 'RECEIVED',
          paymentsTracked: true,
          purchaseDate: businessDayStart(today),
          receivedDate: new Date(),
        },
      })
    ).id;
  };

  const paid = async (purchaseId: string, amount = 600_000) => {
    const res = await send('post', PAYMENTS, owner, {
      ids: { id: purchaseId },
      body: { amount, paymentMethodId: transfer, paymentDate: today },
      key: randomUUID(),
    });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return res.body.payment.id as string;
  };

  const attach = (purchaseId: string, paymentId: string, key: string, cookie: string | null = owner) =>
    send('post', LINKS, cookie, { ids: { id: purchaseId, paymentId }, body: { key } });

  const detach = (purchaseId: string, paymentId: string, receiptId: string, cookie: string | null = owner) =>
    send('delete', LINK, cookie, { ids: { id: purchaseId, paymentId, receiptId } });

  const receiptsOf = async (purchaseId: string, paymentId: string): Promise<Receipt[]> => {
    const res = await send('get', PURCHASE, owner, { ids: { id: purchaseId } });
    const found = (res.body.payments as { id: string; receipts: Receipt[] }[]).find((row) => row.id === paymentId);
    return found?.receipts ?? [];
  };

  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('soporte-alfa');
    beta = await fixtures.createTenant('soporte-beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    transfer = (await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Transferencia', type: 'TRANSFER' } })).id;
    supplierId = (await db.supplier.create({ data: { organizationId: alpha.organization.id, name: 'Calzado del Valle' } })).id;
  });

  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.paymentReceiptLink.deleteMany({ where: { organizationId } });
    await db.paymentReceipt.deleteMany({ where: { organizationId } });
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  it('el pago se guarda sin foto; después se sube el recibo, se asocia y el propietario lo vuelve a ver', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    expect(await receiptsOf(id, paymentId)).toEqual([]);

    const res = await upload(owner, await receiptPhoto());
    expect(res.status).toBe(201);
    const key = res.body.key as string;
    expect(key).toMatch(new RegExp(`^${alpha.organization.id}/payment-receipts/[0-9a-f-]{36}\\.webp$`));

    const linked = await attach(id, paymentId, key);
    expect(linked.status).toBe(201);
    const [receipt] = linked.body.receipts as Receipt[];
    expect(linked.body.receipts).toHaveLength(1);
    expect(receipt?.url).toBe(`${API_URL}/api/v1/payment-receipts/${receipt?.id}`);
    expect(await receiptsOf(id, paymentId)).toEqual(linked.body.receipts);

    const image = await view(receipt?.url ?? '', owner);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/webp');
    expect(image.headers['cache-control']).toBe('private, no-store');
    expect(await sharp(image.body as Buffer).metadata()).toMatchObject({ format: 'webp', width: 900, height: 1200 });
  });

  it('asociar dos veces la misma foto no la duplica ni deja dos registros en la Bitácora', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    const key = await uploaded();

    const first = await attach(id, paymentId, key);
    const again = await attach(id, paymentId, key);

    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.receipts).toEqual(first.body.receipts);
    expect(await receiptsOf(id, paymentId)).toHaveLength(1);
    expect(await auditOf('supplier_payment.receipt_added', paymentId)).toHaveLength(1);
  });

  it('un pago lleva como máximo 3 soportes', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    for (let index = 0; index < 3; index++) expect((await attach(id, paymentId, await uploaded())).status).toBe(201);

    const fourth = await attach(id, paymentId, await uploaded());

    expect(fourth.status).toBe(409);
    expect(fourth.body.detail).toBe('Un pago lleva como máximo 3 soportes');
    expect(await receiptsOf(id, paymentId)).toHaveLength(3);
  });

  it('con dos subidas a la vez sobre un pago con 2 soportes, solo entra una', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    for (let index = 0; index < 2; index++) await attach(id, paymentId, await uploaded());
    const [one, two] = [await uploaded(), await uploaded()];

    const results = await Promise.all([attach(id, paymentId, one), attach(id, paymentId, two)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await db.paymentReceiptLink.count({ where: { targetId: paymentId } })).toBe(3);
  });

  it('quitar una foto la saca del pago, borra el archivo que nadie enlaza y queda en la Bitácora sin la imagen ni su dirección', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    const key = await uploaded();
    const [receipt] = (await attach(id, paymentId, key)).body.receipts as Receipt[];

    const removed = await detach(id, paymentId, receipt?.id ?? '');

    expect(removed.status).toBe(200);
    expect(removed.body.receipts).toEqual([]);
    expect(await receiptsOf(id, paymentId)).toEqual([]);
    expect(await storage.exists(key)).toBe(false);
    expect((await view(receipt?.url ?? '', owner)).status).toBe(404);
    expect((await detach(id, paymentId, receipt?.id ?? '')).status).toBe(404);

    const [added] = await auditOf('supplier_payment.receipt_added', paymentId);
    const [gone] = await auditOf('supplier_payment.receipt_removed', paymentId);
    expect(added?.newValues).toMatchObject({ purchaseId: id, amount: 600_000, paymentDate: today, receipts: 1 });
    expect(gone?.oldValues).toMatchObject({ purchaseId: id, amount: 600_000, paymentDate: today, receipts: 0 });
    const written = JSON.stringify([added?.newValues, added?.oldValues, gone?.newValues, gone?.oldValues, added?.metadata]);
    expect(written).not.toContain(key);
    expect(written).not.toContain(receipt?.id ?? '');
    expect(written).not.toContain('payment-receipts');

    const bitacora = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'supplier_payment.receipt_added' } });
    expect(bitacora.status).toBe(200);
    expect(bitacora.body.data[0]).toMatchObject({
      eventLabel: 'Soporte de pago agregado',
      description: expect.stringMatching(new RegExp(`^SOP-T\\d+ · pago por \\$\\s600\\.000 del ${today}$`)),
    });

    const detail = await send('get', '/api/v1/audit-logs/{id}', owner, { ids: { id: bitacora.body.data[0].id } });
    expect(detail.status).toBe(200);
    const changes = detail.body.changes as { field: string; label: string; after: string | null }[];
    const receiptsRow = changes.find((change) => change.field === 'receipts');
    expect(receiptsRow).toMatchObject({ label: 'Soportes', after: '1' });
    for (const change of changes) expect(change.label).not.toMatch(/^[a-z]+[A-Z_]?[A-Za-z_]*$/);
    expect(changes.map((change) => change.label)).not.toContain('receipts');
  });

  const splitPayment = async () => {
    const supplier = (await db.supplier.create({ data: { organizationId: alpha.organization.id, name: `Reparto ${randomUUID().slice(0, 6)}` } })).id;
    await purchase(alpha.organization.id, supplier, 500_000);
    await purchase(alpha.organization.id, supplier, 300_000);
    const lines = ((await send('get', PREVIEW, owner, { ids: { id: supplier }, query: { amount: 600_000 } })).body.lines as {
      purchaseId: string;
      amount: number;
    }[]).map(({ purchaseId, amount }) => ({ purchaseId, amount }));
    const split = await send('post', SPLIT, owner, {
      ids: { id: supplier },
      body: { amount: 600_000, paymentMethodId: transfer, allocation: lines },
      key: randomUUID(),
    });
    expect(split.status).toBe(201);
    const [first, second] = split.body.payments as { id: string; purchaseId: string }[];
    if (!first || !second) throw new Error('reparto sin dos pagos');
    return [first, second] as const;
  };

  it('un pago repartido muestra la misma foto en cada compra; quitarla de una la quita de todas, con un registro por parte', async () => {
    const [first, second] = await splitPayment();
    const key = await uploaded();

    const linked = await attach(first.purchaseId, first.id, key);

    expect(linked.status).toBe(201);
    const [onFirst] = await receiptsOf(first.purchaseId, first.id);
    const [onSecond] = await receiptsOf(second.purchaseId, second.id);
    expect(onFirst?.id).toBeDefined();
    expect(onSecond?.id).toBe(onFirst?.id);
    expect(await db.paymentReceipt.count({ where: { storageKey: key } })).toBe(1);

    const removed = await detach(first.purchaseId, first.id, onFirst?.id ?? '');

    expect(removed.status).toBe(200);
    expect(removed.body.receipts).toEqual([]);
    expect(await receiptsOf(first.purchaseId, first.id)).toEqual([]);
    expect(await receiptsOf(second.purchaseId, second.id)).toEqual([]);
    expect(await db.paymentReceipt.count({ where: { storageKey: key } })).toBe(0);
    expect(await storage.exists(key)).toBe(false);
    expect((await view(onSecond?.url ?? '', owner)).status).toBe(404);
    const [goneFirst] = await auditOf('supplier_payment.receipt_removed', first.id);
    const [goneSecond] = await auditOf('supplier_payment.receipt_removed', second.id);
    expect(goneFirst?.oldValues).toMatchObject({ purchaseId: first.purchaseId, receipts: 0 });
    expect(goneSecond?.oldValues).toMatchObject({ purchaseId: second.purchaseId, receipts: 0 });
  });

  it('dos quitas a la vez de la misma foto en las partes de un reparto no dejan el archivo huérfano', async () => {
    const [first, second] = await splitPayment();
    const key = await uploaded();
    const [receipt] = (await attach(first.purchaseId, first.id, key)).body.receipts as Receipt[];

    const results = await Promise.all([
      detach(first.purchaseId, first.id, receipt?.id ?? ''),
      detach(second.purchaseId, second.id, receipt?.id ?? ''),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 404]);
    expect(await db.paymentReceiptLink.count({ where: { receiptId: receipt?.id ?? '' } })).toBe(0);
    expect(await db.paymentReceipt.count({ where: { storageKey: key } })).toBe(0);
    expect(await storage.exists(key)).toBe(false);
  });

  it('un reparto con 3 fotos acepta otra después de quitar una', async () => {
    const [first, second] = await splitPayment();
    for (let index = 0; index < 3; index++) {
      expect((await attach(first.purchaseId, first.id, await uploaded())).status).toBe(201);
    }
    const [oldest] = await receiptsOf(first.purchaseId, first.id);
    expect((await detach(first.purchaseId, first.id, oldest?.id ?? '')).status).toBe(200);

    const added = await attach(first.purchaseId, first.id, await uploaded());

    expect(added.status).toBe(201);
    expect(await receiptsOf(first.purchaseId, first.id)).toHaveLength(3);
    expect(await receiptsOf(second.purchaseId, second.id)).toHaveLength(3);
  });

  it('editar el pago conserva sus fotos; al borrarlo dejan de verse, pero se guardan', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    const key = await uploaded();
    const [receipt] = (await attach(id, paymentId, key)).body.receipts as Receipt[];

    const edited = await send('patch', PAYMENT, owner, { ids: { id, paymentId }, body: { amount: 500_000 } });
    expect(edited.status).toBe(200);
    expect(edited.body.payment.receipts).toEqual([receipt]);

    expect((await send('delete', PAYMENT, owner, { ids: { id, paymentId } })).status).toBe(200);
    expect((await view(receipt?.url ?? '', owner)).status).toBe(404);
    expect(await db.paymentReceiptLink.count({ where: { targetId: paymentId } })).toBe(1);
    expect(await storage.exists(key)).toBe(true);
  });

  it('la limpieza de imágenes huérfanas no borra un soporte enlazado, aunque su pago esté borrado, y sí uno que nadie asoció', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    const linkedKey = await uploaded();
    await attach(id, paymentId, linkedKey);
    await send('delete', PAYMENT, owner, { ids: { id, paymentId } });
    const lonelyKey = await uploaded();
    const later = new Date(Date.now() + 25 * HOUR);

    const summary = await sweepOrphanImages(systemDb, storage, { apply: true, now: later });

    expect(summary.orphans).toContain(lonelyKey);
    expect(summary.orphans).not.toContain(linkedKey);
    expect(await storage.exists(linkedKey)).toBe(true);
    expect(await storage.exists(lonelyKey)).toBe(false);
  });

  it('la ruta pública de imágenes no entrega un soporte', async () => {
    const key = await uploaded();

    const res = await request(app).get(`/api/v1/images/${key}`);

    expect(res.status).toBe(404);
  });

  it('sin sesión, un administrador y otro negocio no suben, asocian, ven ni quitan soportes', async () => {
    const id = await purchase();
    const paymentId = await paid(id);
    const key = await uploaded();
    const [receipt] = (await attach(id, paymentId, key)).body.receipts as Receipt[];
    const url = receipt?.url ?? '';
    const betaKey = await uploaded(betaOwner);

    expect((await upload(null, await receiptPhoto())).status).toBe(401);
    expect((await upload(admin, await receiptPhoto())).status).toBe(403);
    expect((await attach(id, paymentId, key, null)).status).toBe(401);
    expect((await attach(id, paymentId, key, admin)).status).toBe(403);
    expect((await attach(id, paymentId, key, betaOwner)).status).toBe(404);
    expect((await attach(id, paymentId, betaKey)).status).toBe(422);
    expect((await view(url, null)).status).toBe(401);
    expect((await view(url, admin)).status).toBe(403);
    expect((await view(url, betaOwner)).status).toBe(404);
    expect((await detach(id, paymentId, receipt?.id ?? '', null)).status).toBe(401);
    expect((await detach(id, paymentId, receipt?.id ?? '', admin)).status).toBe(403);
    expect((await detach(id, paymentId, receipt?.id ?? '', betaOwner)).status).toBe(404);
    expect(await receiptsOf(id, paymentId)).toHaveLength(1);
  });

  it('una clave que no se subió o que no es de un soporte responde 422', async () => {
    const id = await purchase();
    const paymentId = await paid(id);

    const missing = await attach(id, paymentId, `${alpha.organization.id}/payment-receipts/${randomUUID()}.webp`);
    const product = await attach(id, paymentId, `${alpha.organization.id}/products/${randomUUID()}.webp`);

    expect([missing.status, product.status]).toEqual([422, 422]);
    expect(missing.body.detail).toBe('No encontramos esa foto. Súbela de nuevo');
  });

  it('un archivo que no es imagen o pesa demasiado da un mensaje claro', async () => {
    const notImage = await upload(owner, Buffer.from('%PDF-1.7 recibo'), 'recibo.pdf');
    const raw = Buffer.alloc(400 * 400 * 3);
    for (let index = 0; index < raw.length; index++) raw[index] = (index * 2654435761) >>> 24;
    const heavy = await sharp(raw, { raw: { width: 400, height: 400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
    const tooBig = await upload(owner, heavy, 'recibo.png');

    expect(notImage.status).toBe(415);
    expect(notImage.body.detail).toBe('Formato no permitido. Usa JPG, PNG o WebP');
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.detail).toMatch(/^La imagen supera el máximo de/);
  });

  it('el propietario sabe por /me si puede adjuntar soportes; el administrador no', async () => {
    const mine = await send('get', '/api/v1/me', owner);
    const theirs = await send('get', '/api/v1/me', admin);

    expect(mine.body.features).toEqual({ paymentReceipts: true });
    expect(theirs.body.features).toEqual({ paymentReceipts: false });
  });
});

describe('soportes de pago sin almacenamiento de imágenes', () => {
  const app = createApp({ imageStorage: null });
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let owner: string;

  beforeAll(async () => {
    alpha = await fixtures.createTenant('soporte-sin-bucket');
    owner = await signIn(app, alpha.owner.email);
  });
  afterAll(() => fixtures.cleanUp());

  it('/me dice que no se pueden adjuntar y subir uno responde 503', async () => {
    const me = await request(app).get('/api/v1/me').set('cookie', owner);
    const res = await request(app).post(UPLOAD).set('cookie', owner).attach('file', await receiptPhoto(), 'recibo.jpg');

    expect(me.body.features).toEqual({ paymentReceipts: false });
    expect(res.status).toBe(503);
    expect(alpha.organization.id).toBeDefined();
  });
});
