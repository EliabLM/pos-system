import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { closeShiftForActor, countShiftCloseForActor, openShiftForActor } from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #329: closing a shift from the web cancels its ventas pendientes de
 * aprobación and says how many. The rules live in the core and are covered by
 * HTTP in the API; this checks what the web's action answers.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
let organizationId = '';
const app = appDb(() => organizationId);
const TAG = `CI-329-${Date.now()}`;
let admin: Actor;
let userId: string;
let storeId: string;
let cashRegisterId: string;
let sellerId: string;

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  storeId = (
    await db.store.create({ data: { organizationId, name: TAG, address: 'Prueba CI', saleNumberPrefix: 'T329' } })
  ).id;
  userId = (
    await db.user.create({ data: { email: `${TAG.toLowerCase()}@test.co`, name: TAG, emailVerified: true } })
  ).id;
  await db.membership.create({ data: { userId, organizationId, role: 'ADMIN', status: 'ACTIVE' } });
  admin = { userId, organizationId, role: 'ADMIN', storeId };
  cashRegisterId = (await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja` } })).id;
  sellerId = (await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } })).id;
});

after(async () => {
  await db.auditLog.deleteMany({ where: { actorUserId: userId } });
  await db.pendingSale.deleteMany({ where: { organizationId } });
  await db.cashShift.deleteMany({ where: { organizationId } });
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.seller.deleteMany({ where: { organizationId } });
  await db.membership.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

test('al cerrar el turno la respuesta dice cuántas ventas pendientes se cancelaron', async () => {
  const opened = await openShiftForActor(app, admin, { cashRegisterId, base: 0 });
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;
  const pending = await db.pendingSale.create({
    data: { organizationId, storeId, shiftId, requestedById: userId, sellerId, saleStatus: 'PAID', total: 3000 },
  });
  const counted = await countShiftCloseForActor(app, admin, shiftId, { countedCash: 0 });
  assert.equal(counted.status, 200, counted.message);

  const closed = await closeShiftForActor(app, admin, shiftId, {});

  assert.equal(closed.status, 200, closed.message);
  assert.equal(closed.data?.cancelledPendingSales, 1);
  const stored = await db.pendingSale.findUniqueOrThrow({ where: { id: pending.id } });
  assert.equal(stored.status, 'CANCELLED');
  assert.equal(stored.reason, 'Turno cerrado sin aprobación');
});
