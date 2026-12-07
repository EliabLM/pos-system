import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { getShiftsForActor, getShiftReportForActor } from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-44: turnos del día de una caja y reporte de cierre completo against
 * real PostgreSQL (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-82-${Date.now()}`;

let organizationId: string;
let storeId: string;
let registerIds: string[];
let userIds: string[];
let adminA: Actor;
let adminB: Actor;
let owner: Actor;
const shiftIds: Record<string, string> = {};

// 2026-03-10 and 2026-03-11 in America/Bogota (UTC-5).
const at = (iso: string) => new Date(`${iso}-05:00`);

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const store = await db.store.create({
    data: { organizationId, name: `${TAG}-A`, address: 'Calle A', saleNumberPrefix: 'T82' },
  });
  storeId = store.id;
  registerIds = [];
  for (let index = 0; index < 2; index++) {
    const register = await db.cashRegister.create({
      data: { organizationId, storeId, name: `${TAG}-caja-${index}` },
    });
    registerIds.push(register.id);
  }
  userIds = [];
  const created: Actor[] = [];
  for (const [index, role] of (['ADMIN', 'ADMIN', 'OWNER'] as const).entries()) {
    const user = await db.user.create({
      data: { email: `${TAG.toLowerCase()}-${index}@test.co`, name: `${TAG} ${index}`, emailVerified: true },
    });
    userIds.push(user.id);
    await db.membership.create({ data: { userId: user.id, organizationId, role, status: 'ACTIVE' } });
    created.push({ userId: user.id, organizationId, role, storeId: role === 'OWNER' ? null : storeId });
  }
  [adminA, adminB, owner] = created;

  const closed = async (
    key: string,
    cashRegisterId: string,
    openedById: string,
    openedAt: string,
    closedAt: string | null,
    extra: Record<string, unknown> = {}
  ) => {
    const shift = await db.cashShift.create({
      data: {
        organizationId,
        cashRegisterId,
        openedById,
        openedAt: at(openedAt),
        base: 1000,
        status: closedAt ? 'CLOSED' : 'OPEN',
        ...(closedAt && {
          closedAt: at(closedAt),
          closedById: openedById,
          countedCash: 1000,
          expectedCash: 1000,
          difference: 0,
        }),
        ...extra,
      },
    });
    shiftIds[key] = shift.id;
  };
  // Caja 0, day 10: a long shift and a short one; caja 0, day 11; caja 1, day 10 (adminB).
  await closed('long', registerIds[0], adminA.userId, '2026-03-10T08:00:00', '2026-03-10T14:00:00');
  await closed('short', registerIds[0], adminA.userId, '2026-03-10T20:00:00', '2026-03-10T20:05:00');
  await closed('nextDay', registerIds[0], adminA.userId, '2026-03-11T08:00:00', '2026-03-11T09:00:00');
  await closed('otherCaja', registerIds[1], adminB.userId, '2026-03-10T09:00:00', null, {
    proposedBase: 900,
    baseDifference: 100,
  });
});

after(async () => {
  await db.cashShift.deleteMany({ where: { organizationId } });
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.membership.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

test('el propietario ve todos los turnos de una caja en un día, incluidos los cortos', async () => {
  const result = await getShiftsForActor(app, owner, { date: '2026-03-10', cashRegisterId: registerIds[0] });
  assert.equal(result.status, 200, result.message);
  const ids = result.data!.items.map((shift) => shift.id).sort();
  assert.deepEqual(ids, [shiftIds.long, shiftIds.short].sort());
});

test('sin caja, el propietario ve los turnos de todas las cajas del día, abiertos y cerrados', async () => {
  const result = await getShiftsForActor(app, owner, { date: '2026-03-10' });
  assert.equal(result.status, 200, result.message);
  const ids = result.data!.items.map((shift) => shift.id).sort();
  assert.deepEqual(ids, [shiftIds.long, shiftIds.short, shiftIds.otherCaja].sort());
});

test('un administrador solo ve sus propios turnos del día', async () => {
  const result = await getShiftsForActor(app, adminA, { date: '2026-03-10' });
  assert.equal(result.status, 200, result.message);
  assert.deepEqual(result.data!.items.map((shift) => shift.id).sort(), [shiftIds.long, shiftIds.short].sort());
  const other = await getShiftsForActor(app, adminA, { date: '2026-03-10', cashRegisterId: registerIds[1] });
  assert.deepEqual(other.data!.items, []);
});

test('el reporte trae la base propuesta y la diferencia con el cierre anterior', async () => {
  await db.cashShift.update({
    where: { id: shiftIds.otherCaja },
    data: { status: 'CLOSED', closedAt: at('2026-03-10T18:00:00'), closedById: adminB.userId, countedCash: 1000, expectedCash: 1000, difference: 0 },
  });
  const report = await getShiftReportForActor(app, owner, shiftIds.otherCaja);
  assert.equal(report.status, 200, report.message);
  assert.equal(Number(report.data!.shift.proposedBase), 900);
  assert.equal(Number(report.data!.shift.baseDifference), 100);
});
