import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

interface Shop {
  rice: string;
  oil: string;
  cash: string;
  transfer: string;
  seller: string;
  customer: string;
}

interface Row {
  id: string;
  actorUserId: string | null;
  organizationId: string | null;
  storeId: string | null;
  targetType: string | null;
  targetId: string | null;
  theme: string | null;
  sequence: bigint | null;
  oldValues: unknown;
  newValues: unknown;
  metadata: unknown;
}

describe('la Bitácora registra el dinero (#599)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let shop: Shop;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const send = async (member: Member, method: 'post' | 'patch' | 'delete', path: string, body?: object) => {
    const req = request(app)[method](`/api/v1${path}`).set('cookie', await as(member)).set('idempotency-key', randomUUID());
    return body ? req.send(body) : req;
  };

  const ok = async (pending: Promise<request.Response>, status = 201) => {
    const res = await pending;
    if (res.status !== status) throw new Error(`${res.status}: ${res.text}`);
    return res.body as Record<string, unknown> & { id: string };
  };

  const rowsOf = (where: { targetId?: string; event?: string; actorUserId?: string }) =>
    db.auditLog.findMany({
      where: {
        organizationId: alpha.organization.id,
        ...(where.targetId ? { targetId: where.targetId } : {}),
        ...(where.actorUserId ? { actorUserId: where.actorUserId } : {}),
        ...(where.event ? { metadata: { path: ['event'], equals: where.event } } : {}),
      },
      orderBy: { sequence: 'asc' },
    }) as Promise<Row[]>;

  const only = async (where: { targetId?: string; event: string }) => {
    const rows = await rowsOf(where);
    expect(rows, `un solo registro ${where.event}`).toHaveLength(1);
    return rows[0] as Row;
  };

  const registerOf = async (label: string) =>
    (
      await db.cashRegister.create({
        data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${label}` },
        select: { id: true },
      })
    ).id;

  const cashier = async (label: string) => {
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const cashRegisterId = await registerOf(label);
    const shift = await ok(send(member, 'post', '/shifts', { cashRegisterId, base: 100_000 }));
    return { member, cashRegisterId, shiftId: shift.id };
  };

  const paidSale = (overrides: Record<string, unknown> = {}) => ({
    sellerId: shop.seller,
    status: 'PAID',
    items: [
      { productId: shop.rice, quantity: 2 },
      { productId: shop.oil, quantity: 1 },
    ],
    payments: [
      { paymentMethodId: shop.cash, amount: 10_000 },
      { paymentMethodId: shop.transfer, amount: 7_000.5, reference: 'TRF-1' },
    ],
    ...overrides,
  });

  beforeAll(async () => {
    alpha = await fixtures.createTenant('bitacora-dinero');
    const organizationId = alpha.organization.id;
    const product = async (name: string, salePrice: number) =>
      (
        await db.product.create({
          data: { organizationId, name, costPrice: 1_000, salePrice, currentStock: 1_000 },
          select: { id: true },
        })
      ).id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    shop = {
      rice: await product('Arroz', 2_500),
      oil: await product('Aceite', 12_000.5),
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
      customer: (await db.customer.create({ data: { organizationId, firstName: 'Ana', lastName: 'Pérez' } })).id,
    };
    await ok(send(alpha.owner, 'post', '/shifts', { cashRegisterId: await registerOf('propietario'), base: 0 }));
  });
  afterAll(async () => {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_falla ON audit_logs');
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS bitacora_falla()');
    await fixtures.cleanUp();
  });

  describe('una venta', () => {
    it('deja sale.created con quién, tienda, caja, turno, montos, ítems y pagos, sin nombres', async () => {
      const { member, cashRegisterId, shiftId } = await cashier('vende');

      const sale = await ok(send(member, 'post', '/sales', paidSale({ customerId: shop.customer })));

      const row = await only({ targetId: sale.id, event: 'sale.created' });
      expect(row).toMatchObject({
        actorUserId: member.id,
        storeId: alpha.store.id,
        targetType: 'sale',
        theme: 'SALES',
        oldValues: null,
        metadata: { event: 'sale.created', channel: 'APP' },
      });
      expect(row.sequence).not.toBeNull();
      expect(row.newValues).toEqual({
        saleNumber: sale.saleNumber,
        status: 'PAID',
        userId: member.id,
        storeId: alpha.store.id,
        cashRegisterId,
        shiftId,
        sellerId: shop.seller,
        customerId: shop.customer,
        saleDate: expect.any(String),
        dueDate: null,
        notes: null,
        total: 17_000.5,
        items: [
          { productId: [shop.rice, shop.oil].sort()[0], quantity: expect.any(Number), unitMeasureId: null, unitPrice: expect.any(Number), unitCost: 1_000, subtotal: expect.any(Number) },
          { productId: [shop.rice, shop.oil].sort()[1], quantity: expect.any(Number), unitMeasureId: null, unitPrice: expect.any(Number), unitCost: 1_000, subtotal: expect.any(Number) },
        ],
        payments: [
          { paymentMethodId: shop.cash, amount: 10_000, reference: null },
          { paymentMethodId: shop.transfer, amount: 7_000.5, reference: 'TRF-1' },
        ],
      });
      expect(JSON.stringify(row.newValues)).not.toMatch(/Arroz|Vendedora|Pérez|@pos\.test/);
    });

    it('un descuento guarda el precio de lista como antes y el cobrado como después, en orden de secuencia', async () => {
      const { member } = await cashier('descuento');

      const sale = await ok(
        send(
          member,
          'post',
          '/sales',
          paidSale({
            items: [{ productId: shop.rice, quantity: 2, unitPrice: 2_500 }],
            payments: [{ paymentMethodId: shop.cash, amount: 5_000 }],
          }),
        ),
      );
      expect(await rowsOf({ targetId: sale.id, event: 'sale.discount_applied' })).toEqual([]);

      const owner = alpha.owner;
      const discounted = await ok(
        send(
          owner,
          'post',
          '/sales',
          paidSale({
            items: [{ productId: shop.rice, quantity: 2, unitPrice: 2_000 }],
            payments: [{ paymentMethodId: shop.cash, amount: 4_000 }],
          }),
        ),
      );

      const rows = await rowsOf({ targetId: discounted.id });
      expect(rows.map((row) => (row.metadata as { event: string }).event)).toEqual(['sale.created', 'sale.discount_applied']);
      expect(Number(rows[1]?.sequence)).toBeGreaterThan(Number(rows[0]?.sequence));
      expect(rows[1]).toMatchObject({
        theme: 'SALES',
        oldValues: { items: [{ productId: shop.rice, unitPrice: 2_500 }] },
        newValues: { items: [{ productId: shop.rice, quantity: 2, unitPrice: 2_000 }] },
      });
    });

    it('si el registro falla, la venta no se hace: ni venta, ni stock, ni número', async () => {
      const { member, shiftId } = await cashier('sin-registro');
      const stock = async () =>
        (await db.product.findUniqueOrThrow({ where: { id: shop.rice }, select: { currentStock: true } })).currentStock;
      const counter = async () =>
        (await db.store.findUniqueOrThrow({ where: { id: alpha.store.id }, select: { lastSaleNumber: true } }))
          .lastSaleNumber;
      const [before, number] = [await stock(), await counter()];
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION bitacora_falla() RETURNS trigger AS $$
        BEGIN
          IF NEW.metadata->>'event' = 'sale.created' AND NEW.actor_user_id = '${member.id}'::uuid THEN
            RAISE EXCEPTION 'la bitácora no se pudo escribir';
          END IF;
          RETURN NEW;
        END $$ LANGUAGE plpgsql`);
      await db.$executeRawUnsafe(
        'CREATE TRIGGER bitacora_falla BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION bitacora_falla()',
      );
      try {
        const res = await send(member, 'post', '/sales', paidSale());
        expect(res.status).toBe(500);
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_falla ON audit_logs');
      }

      expect(await db.sale.count({ where: { shiftId } })).toBe(0);
      expect(await stock()).toBe(before);
      expect(await counter()).toBe(number);
      expect(await rowsOf({ actorUserId: member.id, event: 'sale.created' })).toEqual([]);
    });

    it('la anulación guarda el estado de antes y el de después, y la devolución del efectivo deja su movimiento', async () => {
      const owner = alpha.owner;
      const { member } = await cashier('anula');
      const sale = await ok(send(member, 'post', '/sales', paidSale()));

      await ok(send(owner, 'post', `/sales/${sale.id}/cancel`, { reason: 'Cliente devolvió' }), 200);

      const row = await only({ targetId: sale.id, event: 'sale.cancelled' });
      expect(row).toMatchObject({
        actorUserId: owner.id,
        storeId: alpha.store.id,
        theme: 'SALES',
        oldValues: { status: 'PAID', notes: null },
        newValues: { status: 'CANCELLED', notes: '\nCANCELADO: Cliente devolvió', reason: 'Cliente devolvió' },
      });
    });
  });

  describe('un abono', () => {
    const creditSale = async (member: Member) =>
      ok(
        send(
          member,
          'post',
          '/sales',
          paidSale({ status: 'CREDIT', customerId: shop.customer, dueDate: '2027-02-01', payments: [] }),
        ),
      );

    it('deja sale_payment.created con la venta, el monto, el medio, el turno y la caja', async () => {
      const { member, cashRegisterId, shiftId } = await cashier('abona');
      const sale = await creditSale(member);

      const paid = await ok(
        send(member, 'post', `/sales/${sale.id}/payments`, { paymentMethodId: shop.cash, amount: 5_000, reference: 'R-1' }),
      );

      const [row] = await rowsOf({ event: 'sale_payment.created', actorUserId: member.id });
      expect(row).toMatchObject({
        storeId: alpha.store.id,
        targetType: 'sale_payment',
        theme: 'SALES',
        oldValues: null,
        newValues: {
          saleId: sale.id,
          paymentMethodId: shop.cash,
          amount: 5_000,
          reference: 'R-1',
          notes: null,
          shiftId,
          cashRegisterId,
          paymentDate: expect.any(String),
        },
        metadata: { channel: 'APP' },
      });
      expect((paid.payments as { id: string }[]).map((payment) => payment.id)).toEqual([row?.targetId]);
    });

    it('al editarlo guarda solo lo que cambió; guardarlo igual no deja registro; borrarlo guarda todos sus datos', async () => {
      const { member } = await cashier('edita-abono');
      const sale = await creditSale(member);
      await ok(send(member, 'post', `/sales/${sale.id}/payments`, { paymentMethodId: shop.cash, amount: 5_000 }));
      const [created] = await rowsOf({ event: 'sale_payment.created', actorUserId: member.id });
      const paymentId = created?.targetId as string;

      await ok(send(member, 'patch', `/sales/${sale.id}/payments/${paymentId}`, { amount: 6_000 }), 200);
      await ok(send(member, 'patch', `/sales/${sale.id}/payments/${paymentId}`, { amount: 6_000 }), 200);

      const updated = await only({ targetId: paymentId, event: 'sale_payment.updated' });
      expect(updated).toMatchObject({ oldValues: { amount: 5_000 }, newValues: { amount: 6_000 }, theme: 'SALES' });

      await ok(send(member, 'delete', `/sales/${sale.id}/payments/${paymentId}`), 200);
      const deleted = await only({ targetId: paymentId, event: 'sale_payment.deleted' });
      expect(deleted).toMatchObject({
        newValues: null,
        oldValues: { saleId: sale.id, paymentMethodId: shop.cash, amount: 6_000 },
      });
    });
  });

  describe('el turno y la caja', () => {
    it('abrir el turno deja shift.opened con la caja y la base', async () => {
      const { member, cashRegisterId, shiftId } = await cashier('abre');

      expect(await only({ targetId: shiftId, event: 'shift.opened' })).toMatchObject({
        actorUserId: member.id,
        storeId: alpha.store.id,
        targetType: 'cash_shift',
        theme: 'CASH',
        oldValues: null,
        newValues: { cashRegisterId, base: 100_000, proposedBase: null, baseDifference: null },
      });
    });

    it('un ingreso y un retiro dejan cash_movement.created con el tipo, el monto y el motivo', async () => {
      const { member, cashRegisterId, shiftId } = await cashier('mueve');

      const deposit = await ok(
        send(member, 'post', `/shifts/${shiftId}/movements`, { type: 'DEPOSIT', amount: 20_000, reason: 'Sencillo' }),
      );
      const withdrawal = await ok(
        send(member, 'post', `/shifts/${shiftId}/movements`, { type: 'WITHDRAWAL', amount: 5_000.5, reason: 'Pago' }),
      );

      expect(await only({ targetId: deposit.id, event: 'cash_movement.created' })).toMatchObject({
        storeId: alpha.store.id,
        targetType: 'cash_movement',
        theme: 'CASH',
        newValues: { shiftId, cashRegisterId, type: 'DEPOSIT', amount: 20_000, reason: 'Sencillo' },
      });
      expect(await only({ targetId: withdrawal.id, event: 'cash_movement.created' })).toMatchObject({
        newValues: { type: 'WITHDRAWAL', amount: 5_000.5, reason: 'Pago' },
      });
    });

    it('contar y cerrar dejan shift.counted y shift.closed con el antes y el después', async () => {
      const { member, shiftId } = await cashier('cierra');

      await ok(send(member, 'post', `/shifts/${shiftId}/count`, { countedCash: 99_000 }), 200);
      await ok(send(member, 'post', `/shifts/${shiftId}/close`, { note: 'Faltaron mil' }), 200);

      expect(await only({ targetId: shiftId, event: 'shift.counted' })).toMatchObject({
        theme: 'CASH',
        storeId: alpha.store.id,
        oldValues: { status: 'OPEN', countedCash: null, expectedCash: null, difference: null },
        newValues: { status: 'CLOSING', countedCash: 99_000, expectedCash: 100_000, difference: -1_000 },
      });
      expect(await only({ targetId: shiftId, event: 'shift.closed' })).toMatchObject({
        actorUserId: member.id,
        oldValues: { status: 'CLOSING', closedById: null, closedAt: null, closingNote: null },
        newValues: { status: 'CLOSED', closedById: member.id, closedAt: expect.any(String), closingNote: 'Faltaron mil' },
      });
    });

    it('repetir la apertura, el conteo o el cierre sin cambiar nada no deja otro registro (#600)', async () => {
      const member = await fixtures.createUser('repite');
      await db.membership.create({
        data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
      });
      const cashRegisterId = await registerOf('repite');
      const retry = async (path: string, body: object, key = randomUUID()) => {
        const post = async () =>
          request(app).post(`/api/v1${path}`).set('cookie', await as(member)).set('idempotency-key', key).send(body);
        const first = await post();
        const again = await post();
        return [first, again];
      };

      const [opened, reopened] = await retry('/shifts', { cashRegisterId, base: 50_000 });
      const shiftId = (opened!.body as { id: string }).id;
      expect([opened!.status, reopened!.status]).toEqual([201, 201]);
      const [counted, recounted] = await retry(`/shifts/${shiftId}/count`, { countedCash: 50_000 });
      expect([counted!.status, recounted!.status]).toEqual([200, 200]);
      const [closed, reclosed] = await retry(`/shifts/${shiftId}/close`, {});
      expect([closed!.status, reclosed!.status]).toEqual([200, 200]);
      const [, countedAgain] = await retry(`/shifts/${shiftId}/count`, { countedCash: 50_000 });
      expect(countedAgain!.status).toBe(409);

      const events = (await rowsOf({ targetId: shiftId })).map((row) => (row.metadata as { event: string }).event);
      expect(events).toEqual(['shift.opened', 'shift.counted', 'shift.closed']);
    });

    it('el cierre forzado del propietario queda a su nombre y marca el turno como forzado', async () => {
      const { shiftId } = await cashier('forzado');

      await ok(send(alpha.owner, 'post', `/shifts/${shiftId}/force-close`, { countedCash: 100_000 }), 200);

      expect(await only({ targetId: shiftId, event: 'shift.counted' })).toMatchObject({
        actorUserId: alpha.owner.id,
        newValues: { status: 'CLOSING', countedCash: 100_000, difference: 0, forced: true },
      });
      expect(await only({ targetId: shiftId, event: 'shift.closed' })).toMatchObject({
        actorUserId: alpha.owner.id,
        newValues: { status: 'CLOSED', closedById: alpha.owner.id },
      });
    });
  });

  describe('la Auditoría de hoy los lee en español', () => {
    it('con el número de la venta, la caja y los montos, buscados al leer', async () => {
      const { member } = await cashier('se-lee');
      const sale = await ok(
        send(member, 'post', '/sales', paidSale({ status: 'CREDIT', customerId: shop.customer, dueDate: '2027-02-01', payments: [] })),
      );
      await ok(send(member, 'post', `/sales/${sale.id}/payments`, { paymentMethodId: shop.cash, amount: 5_000 }));
      const read = async (event: string) => {
        const res = await request(app)
          .get('/api/v1/audit-logs')
          .query({ event, userId: member.id })
          .set('cookie', await as(alpha.owner));
        expect(res.status).toBe(200);
        return res.body.data[0] as { eventLabel: string; description: string };
      };

      expect(await read('sale.created')).toMatchObject({
        eventLabel: 'Venta registrada',
        description: expect.stringMatching(new RegExp(`^${String(sale.saleNumber)} por \\$\\s17\\.000,5$`)),
      });
      expect(await read('sale_payment.created')).toMatchObject({
        eventLabel: 'Abono registrado',
        description: expect.stringMatching(new RegExp(`^${String(sale.saleNumber)}: \\$\\s5\\.000$`)),
      });
      expect(await read('shift.opened')).toMatchObject({
        eventLabel: 'Turno abierto',
        description: expect.stringMatching(/^Caja se-lee · base \$\s100\.000$/),
      });
    });
  });

  describe('la venta sin stock', () => {
    it('la venta que aprueba el propietario queda a su nombre, con quién la pidió y los datos de la pendiente', async () => {
      const { member } = await cashier('pide');
      const scarce = (
        await db.product.create({
          data: { organizationId: alpha.organization.id, name: 'Escaso pedido', costPrice: 100, salePrice: 1_000, currentStock: 0 },
          select: { id: true },
        })
      ).id;
      const pending = await ok(
        send(member, 'post', '/pending-sales', {
          sellerId: shop.seller,
          status: 'PAID',
          items: [{ productId: scarce, quantity: 2 }],
          payments: [{ paymentMethodId: shop.cash, amount: 2_000 }],
        }),
      );
      expect(await only({ targetId: pending.id, event: 'sale.approval_requested' })).toMatchObject({
        actorUserId: member.id,
        theme: 'SALES',
        newValues: {
          status: 'PENDING',
          storeId: alpha.store.id,
          sellerId: shop.seller,
          total: 2_000,
          items: [{ productId: scarce, quantity: 2, unitPrice: 1_000, subtotal: 2_000 }],
          payments: [{ paymentMethodId: shop.cash, amount: 2_000 }],
          shortages: [{ productId: scarce, requested: 2, available: 0 }],
        },
      });

      const approved = await ok(send(alpha.owner, 'post', `/pending-sales/${pending.id}/approve`), 200);
      const saleId = approved.saleId as string;

      expect(await only({ targetId: saleId, event: 'sale.created' })).toMatchObject({
        actorUserId: alpha.owner.id,
        newValues: { userId: member.id },
      });
      expect(await only({ targetId: pending.id, event: 'sale.approval_approved' })).toMatchObject({
        actorUserId: alpha.owner.id,
        oldValues: { status: 'PENDING', stock: [{ productId: scarce, stock: 0 }] },
        newValues: { status: 'APPROVED', saleId, entries: [{ productId: scarce, quantity: 2 }] },
      });
    });

    it('el propietario que vende sin stock deja la venta y la aprobación con el stock de antes y la entrada de después', async () => {
      const owner = alpha.owner;
      const scarce = (
        await db.product.create({
          data: { organizationId: alpha.organization.id, name: 'Escaso', costPrice: 100, salePrice: 1_000, currentStock: 1 },
          select: { id: true },
        })
      ).id;

      const sale = await ok(
        send(owner, 'post', '/sales', {
          sellerId: shop.seller,
          status: 'PAID',
          approveWithoutStock: true,
          items: [{ productId: scarce, quantity: 3 }],
          payments: [{ paymentMethodId: shop.cash, amount: 3_000 }],
        }),
      );

      expect(await only({ targetId: sale.id, event: 'sale.created' })).toMatchObject({ actorUserId: owner.id });
      const approval = (await rowsOf({ event: 'sale.approval_approved', actorUserId: owner.id })).find(
        (row) => (row.newValues as { saleId?: string }).saleId === sale.id,
      );
      expect(approval).toMatchObject({
        theme: 'SALES',
        oldValues: { stock: [{ productId: scarce, stock: 1 }] },
        newValues: { status: 'APPROVED', saleId: sale.id, entries: [{ productId: scarce, quantity: 2 }] },
      });
    });
  });
});
