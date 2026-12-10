import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  getShiftReportForActor,
  openShiftForActor,
} from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-43: cierre forzado del propietario against real PostgreSQL
 * (`pnpm test:db`). The OWNER closes, with its own count, the shift an ADMIN
 * left open; the shift is marked forced and the caja and the responsible can
 * open a new one. An ADMIN never closes the shift of another.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-81-${Date.now()}`;

let organizationId: string;
let storeId: string;
let registerIds: string[];
let userIds: string[];
let adminA: Actor;
let adminB: Actor;
let owner: Actor;
let demotedOwner: Actor;

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const store = await db.store.create({
    data: { organizationId, name: `${TAG}-A`, address: 'Calle A', saleNumberPrefix: 'T81' },
  });
  storeId = store.id;
  registerIds = [];
  for (let index = 0; index < 4; index++) {
    const register = await db.cashRegister.create({
      data: { organizationId, storeId, name: `${TAG}-caja-${index}` },
    });
    registerIds.push(register.id);
  }

  userIds = [];
  const roles = ['ADMIN', 'ADMIN', 'OWNER', 'ADMIN'] as const;
  const created: Actor[] = [];
  for (const [index, role] of roles.entries()) {
    const user = await db.user.create({
      data: { email: `${TAG.toLowerCase()}-${index}@test.co`, name: `${TAG} ${index}`, emailVerified: true },
    });
    userIds.push(user.id);
    // The last one claims OWNER in its session but is an ADMIN in the database.
    const stored = index === 3 ? 'ADMIN' : role;
    await db.membership.create({
      data: { userId: user.id, organizationId, role: stored, status: 'ACTIVE' },
    });
    created.push({ userId: user.id, organizationId, role, storeId: role === 'OWNER' ? null : storeId });
  }
  [adminA, adminB, owner, demotedOwner] = created;
  demotedOwner = { ...demotedOwner, role: 'OWNER' };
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

/** The two steps of a close that matches. */
async function countAndClose(actor: Actor, shiftId: string, countedCash: number) {
  const counted = await countShiftCloseForActor(app, actor, shiftId, { countedCash });
  assert.equal(counted.status, 200, counted.message);
  return closeShiftForActor(app, actor, shiftId, {});
}

/** Opens a fresh shift for the actor so each test does not rely on the previous one. */
async function openFresh(actor: Actor, cashRegisterId: string, base: number) {
  await db.cashShift.deleteMany({ where: { organizationId, status: 'OPEN', openedById: actor.userId } });
  const opened = await openShiftForActor(app, actor, { cashRegisterId, base });
  assert.equal(opened.status, 201, opened.message);
  return opened.data!;
}

test('el propietario cierra el turno abierto de un administrador y queda forzado', async () => {
  const opened = await openShiftForActor(app, adminA, { cashRegisterId: registerIds[0], base: 100_000 });
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const preview = await countShiftCloseForActor(app, owner, shiftId, { countedCash: 90_000 });
  assert.equal(preview.status, 200, preview.message);
  assert.equal(Number(preview.data!.expectedCash), 100_000);
  assert.equal(Number(preview.data!.difference), -10_000);

  const noNote = await closeShiftForActor(app, owner, shiftId, {});
  assert.equal(noNote.status, 400, 'el descuadre exige nota también en el cierre forzado');

  const closed = await closeShiftForActor(app, owner, shiftId, { note: 'Faltaba el retiro' });
  assert.equal(closed.status, 200, closed.message);
  const shift = closed.data!.shift;
  assert.equal(shift.status, 'CLOSED');
  assert.equal(shift.forced, true);
  assert.equal(shift.closedById, owner.userId);
  assert.equal(shift.openedById, adminA.userId);
  assert.equal(Number(shift.difference), -10_000);

  const report = await getShiftReportForActor(app, owner, shiftId);
  assert.equal(report.status, 200, report.message);
  assert.equal(report.data!.shift.forced, true);
});

test('el cierre normal del responsable no queda forzado', async () => {
  const opened = await openShiftForActor(app, adminB, { cashRegisterId: registerIds[1], base: 50_000 });
  assert.equal(opened.status, 201, opened.message);
  const closed = await countAndClose(adminB, opened.data!.id, 50_000);
  assert.equal(closed.status, 200, closed.message);
  assert.equal(closed.data!.shift.forced, false);
  assert.equal(closed.data!.shift.closedById, adminB.userId);
});

test('un turno en cierre se fuerza con el conteo del responsable, sin recontar', async () => {
  const shift = await openFresh(adminA, registerIds[2], 10_000);
  const counted = await countShiftCloseForActor(app, adminA, shift.id, { countedCash: 9_000 });
  assert.equal(counted.status, 200, counted.message);

  const recount = await countShiftCloseForActor(app, owner, shift.id, { countedCash: 10_000 });
  assert.equal(recount.status, 409, recount.message);
  const closed = await closeShiftForActor(app, owner, shift.id, { note: 'Se desconectó' });

  assert.equal(closed.status, 200, closed.message);
  assert.equal(closed.data!.shift.forced, true);
  assert.equal(Number(closed.data!.shift.countedCash), 9_000);
});

test('un administrador no puede contar ni cerrar el turno de otro', async () => {
  const opened = await openShiftForActor(app, adminA, { cashRegisterId: registerIds[2], base: 10_000 });
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const count = await countShiftCloseForActor(app, adminB, shiftId, { countedCash: 10_000 });
  assert.equal(count.status, 403, count.message);
  const close = await closeShiftForActor(app, adminB, shiftId, {});
  assert.equal(close.status, 403, close.message);

  const still = await db.cashShift.findUniqueOrThrow({ where: { id: shiftId } });
  assert.equal(still.status, 'OPEN');
  assert.equal(still.forced, false);
});

test('un rol de sesión desactualizado no fuerza el cierre: se recomprueba en la transacción', async () => {
  const shift = await openFresh(adminA, registerIds[2], 10_000);
  const result = await countShiftCloseForActor(app, demotedOwner, shift.id, { countedCash: 10_000 });
  assert.equal(result.status, 403, result.message);
  assert.equal((await db.cashShift.findUniqueOrThrow({ where: { id: shift.id } })).status, 'OPEN');
});

test('tras el cierre forzado la caja y el responsable abren un turno nuevo', async () => {
  const shift = await openFresh(adminA, registerIds[2], 10_000);
  const forced = await countAndClose(owner, shift.id, 10_000);
  assert.equal(forced.status, 200, forced.message);

  const again = await openShiftForActor(app, adminA, { cashRegisterId: shift.cashRegisterId, base: 10_000 });
  assert.equal(again.status, 201, again.message);
  const elsewhere = await openShiftForActor(app, adminA, { cashRegisterId: registerIds[3], base: 1 });
  assert.equal(elsewhere.status, 409, 'una persona sigue con un solo turno abierto');
});

test('un turno ya cerrado no se vuelve a cerrar a la fuerza', async () => {
  const shift = await openFresh(adminA, registerIds[2], 10_000);
  const first = await countAndClose(owner, shift.id, 10_000);
  assert.equal(first.status, 200, first.message);
  const result = await closeShiftForActor(app, owner, shift.id, { note: 'x' });
  assert.equal(result.status, 409, result.message);
});
