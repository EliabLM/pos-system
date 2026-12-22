import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

describe('dar de baja a la vez que la persona vende, mueve stock o abre un turno (#452, #531)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
  type Operation = () => Promise<request.Response>;
  let tenant: Tenant;
  let owner: string;
  let cash: string;
  let seller: string;
  let person: Member & { cookie: string; sellerId: string; registerId: string };
  let product: string;

  const post = async (cookie: string, path: string, body: object = {}) =>
    request(app).post(`/api/v1${path}`).set('cookie', cookie).set('idempotency-key', randomUUID()).send(body);
  const created = async (response: Promise<request.Response>): Promise<string> => {
    const res = await response;
    if (res.status !== 201) throw new Error(`${res.status}: ${res.text}`);
    return res.body.id;
  };

  const saleOf = (quantity: number) => ({
    sellerId: seller,
    status: 'PAID',
    items: [{ productId: product, quantity }],
    payments: [{ paymentMethodId: cash, amount: quantity * 3_000 }],
  });
  const sell: Operation = () => post(person.cookie, '/sales', saleOf(1));
  const open: Operation = () => post(person.cookie, '/shifts', { cashRegisterId: person.registerId, base: 100_000 });
  const count = (shift: string) => post(person.cookie, `/shifts/${shift}/count`, { countedCash: 100_000 });
  const openedAndClosed = async (during: () => Promise<unknown> = async () => undefined) => {
    const shift = await created(open());
    await during();
    expect((await count(shift)).status).toBe(200);
    expect((await post(person.cookie, `/shifts/${shift}/close`, { note: 'Prueba' })).status).toBe(200);
  };
  const requestApproval: Operation = () => post(person.cookie, '/pending-sales', saleOf(20));
  const remove: Operation = async () => request(app).delete(`/api/v1/users/${person.id}`).set('cookie', owner);

  const saleOfAnotherInTheirShift = async () => {
    const id = await created(sell());
    await db.sale.update({ where: { id }, data: { userId: tenant.owner.id } });
    await db.stockMovement.updateMany({ where: { reference: id }, data: { userId: tenant.owner.id } });
    return id;
  };

  const recordsOf = async (userId: string) =>
    (await db.sale.count({ where: { userId } })) + (await db.stockMovement.count({ where: { userId } }));
  const isRemoved = async () => (await db.user.findUniqueOrThrow({ where: { id: person.id } })).isDeleted;
  const stock = async () => (await db.product.findUniqueOrThrow({ where: { id: product } })).currentStock;

  const inOrder = async (hold: (tx: Tx) => Promise<unknown>, ...operations: Operation[]) => {
    const running: Promise<request.Response>[] = [];
    await db.$transaction(
      async (tx) => {
        await hold(tx);
        for (const operation of operations) {
          let answered = false;
          const response = operation();
          void response.finally(() => (answered = true));
          running.push(response);
          const expected = running.length;
          for (let attempt = 0; !answered; attempt += 1) {
            const [row] = await db.$queryRaw<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`;
            if ((row?.waiting ?? 0) >= expected) break;
            if (attempt > 1_000) throw new Error(`no hay ${expected} operaciones esperando un bloqueo`);
            await sleep(10);
          }
        }
      },
      { timeout: 40_000 },
    );
    return Promise.all(running);
  };
  const whileRecording = (operation: Operation) =>
    inOrder((tx) => tx.$queryRaw`SELECT id FROM products WHERE id = ${product}::uuid FOR UPDATE`, operation, remove);
  const whileRemoving = (operation: Operation) =>
    inOrder((tx) => tx.$queryRaw`SELECT id FROM sellers WHERE id = ${person.sellerId}::uuid FOR UPDATE`, remove, operation);

  beforeAll(async () => {
    tenant = await fixtures.createTenant('baja-a-la-vez');
    const organizationId = tenant.organization.id;
    owner = await signIn(app, tenant.owner.email);
    cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    seller = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
  });
  beforeEach(async () => {
    const organizationId = tenant.organization.id;
    const label = `cajero-${randomUUID().slice(0, 8)}`;
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: tenant.store.id },
    });
    const own = await db.seller.create({ data: { organizationId, userId: member.id, name: member.name } });
    const register = await db.cashRegister.create({
      data: { organizationId, storeId: tenant.store.id, name: `Caja ${label}` },
    });
    person = { ...member, cookie: await signIn(app, member.email), sellerId: own.id, registerId: register.id };
    product = (
      await db.product.create({
        data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 3_000, currentStock: 10 },
      })
    ).id;
  });
  afterAll(() => fixtures.cleanUp());

  const REMOVED = 'Esta cuenta está dada de baja y no puede vender ni anular ventas';

  it('la venta llega primero: se guarda y la baja se rechaza', async () => {
    await created(open());
    const [winner, loser] = await whileRecording(sell);

    expect(winner?.status).toBe(201);
    expect(loser?.status).toBe(409);
    expect(loser?.body.detail).toBe('No se puede eliminar el usuario. Tiene 2 transacción(es) asociada(s)');
    expect(await isRemoved()).toBe(false);
  });

  it('la baja llega primero: la venta se rechaza y no deja nada', async () => {
    await openedAndClosed();
    const [winner, loser] = await whileRemoving(sell);

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(403);
    expect(loser?.body.detail).toBe(REMOVED);
    expect(await recordsOf(person.id)).toBe(0);
    expect(await stock()).toBe(10);
  });

  it('el movimiento de una anulación llega primero: se guarda y la baja se rechaza', async () => {
    await created(open());
    const sale = await saleOfAnotherInTheirShift();

    const [winner, loser] = await whileRecording(() => post(person.cookie, `/sales/${sale}/cancel`, { reason: 'Prueba' }));

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(409);
    expect(loser?.body.detail).toBe('No se puede eliminar el usuario. Tiene 1 transacción(es) asociada(s)');
    expect(await isRemoved()).toBe(false);
  });

  it('la baja llega primero: la anulación se rechaza y el stock no vuelve', async () => {
    let sale = '';
    await openedAndClosed(async () => {
      sale = await saleOfAnotherInTheirShift();
    });

    const [winner, loser] = await whileRemoving(() => post(person.cookie, `/sales/${sale}/cancel`, { reason: 'Prueba' }));

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(403);
    expect(loser?.body.detail).toBe(REMOVED);
    expect(await recordsOf(person.id)).toBe(0);
    expect(await stock()).toBe(9);
  });

  it('el propietario aprueba primero una venta que pidió la persona: se guarda y la baja se rechaza', async () => {
    await created(open());
    const pending = await created(requestApproval());

    const [winner, loser] = await whileRecording(() => post(owner, `/pending-sales/${pending}/approve`));

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(409);
    expect(await isRemoved()).toBe(false);
  });

  it('lo que pidió quien ya estaba dado de baja con el turno abierto no se aprueba', async () => {
    await created(open());
    const pending = await created(requestApproval());
    await db.user.update({ where: { id: person.id }, data: { isDeleted: true, deletedAt: new Date(), isActive: false } });

    const approval = await post(owner, `/pending-sales/${pending}/approve`);

    expect(approval.status).toBe(409);
    expect(approval.body.detail).toBe('No se puede aprobar: la cuenta de quien la pidió está dada de baja');
    expect(await recordsOf(person.id)).toBe(0);
    expect((await post(owner, `/pending-sales/${pending}/reject`)).status).toBe(200);
  });

  it('la baja llega primero: la persona ya no envía una venta para aprobación', async () => {
    await openedAndClosed();
    const [winner, loser] = await whileRemoving(requestApproval);

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(403);
    expect(loser?.body.detail).toBe(REMOVED);
    expect(await db.pendingSale.count({ where: { requestedById: person.id } })).toBe(0);
  });

  const UNCLOSED = 'No se puede eliminar el usuario. Tiene un turno sin cerrar: primero hay que cerrarlo';
  const personState = async () => ({
    user: await db.user.findUniqueOrThrow({ where: { id: person.id } }),
    memberships: await db.membership.findMany({ where: { userId: person.id }, orderBy: { id: 'asc' } }),
    seller: await db.seller.findUniqueOrThrow({ where: { id: person.sellerId } }),
    sessions: await db.session.count({ where: { userId: person.id } }),
    shifts: await db.cashShift.findMany({ where: { openedById: person.id }, orderBy: { id: 'asc' } }),
    audits: await db.auditLog.count({ where: { targetId: person.id } }),
  });

  it.each([
    ['abierto', async () => undefined],
    ['en cierre', async (shift: string) => expect((await count(shift)).status).toBe(200)],
  ])('con un turno %s, la baja se rechaza y no cambia nada', async (_, prepare) => {
    await prepare(await created(open()));
    const before = await personState();

    const res = await remove();

    expect(res.status).toBe(409);
    expect(res.body.detail).toBe(UNCLOSED);
    expect(await personState()).toEqual(before);
  });

  it('con el turno cerrado, la baja funciona', async () => {
    await openedAndClosed();

    expect((await remove()).status).toBe(200);
    expect(await isRemoved()).toBe(true);
  });

  it('abrir el turno llega primero: queda abierto y la baja se rechaza', async () => {
    const [winner, loser] = await inOrder(
      (tx) => tx.$queryRaw`SELECT id FROM cash_registers WHERE id = ${person.registerId}::uuid FOR UPDATE`,
      open,
      remove,
    );

    expect(winner?.status).toBe(201);
    expect(loser?.status).toBe(409);
    expect(loser?.body.detail).toBe(UNCLOSED);
    expect(await isRemoved()).toBe(false);
  });

  it('la baja llega primero: abrir el turno se rechaza y la caja queda libre', async () => {
    const [winner, loser] = await whileRemoving(open);

    expect(winner?.status).toBe(200);
    expect(loser?.status).toBe(403);
    expect(loser?.body.detail).toBe('Esta cuenta está dada de baja y no puede abrir un turno');
    expect(await db.cashShift.count({ where: { cashRegisterId: person.registerId } })).toBe(0);
  });

  it('quien pasa a propietario mientras tanto no se da de baja', async () => {
    const promoting = async (tx: Tx) => {
      await tx.user.update({ where: { id: person.id }, data: { updatedAt: new Date() } });
      await tx.membership.updateMany({ where: { userId: person.id }, data: { role: 'OWNER' } });
    };

    const [res] = await inOrder(promoting, remove);

    expect(res?.status).toBe(403);
    expect(await isRemoved()).toBe(false);
  });
});
