import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { getShiftsForActor } from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-51: the shift history is paged (cursor), newest first, and keeps the
 * scope by role. Runs against real PostgreSQL (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-100-${Date.now()}`;
const PAGE = 50;
const ADMIN_A_SHIFTS = 60; // OWNER sees 60 + 20 = 80 (> one page)
const ADMIN_B_SHIFTS = 20;

let organizationId: string;
let storeId: string;
let registerId: string;
let userIds: string[];
let adminA: Actor;
let adminB: Actor;
let owner: Actor;

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const store = await db.store.create({
    data: { organizationId, name: `${TAG}-A`, address: 'Calle A', saleNumberPrefix: 'T100' },
  });
  storeId = store.id;
  registerId = (await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja` } })).id;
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

  // One closed shift per hour, from 2026-01-01 on; A owns the even ones until
  // it runs out, B the rest, so ownership interleaves in time.
  const day = 24 * 60 * 60 * 1000;
  const start = Date.parse('2026-01-01T05:00:00Z');
  const data = Array.from({ length: ADMIN_A_SHIFTS + ADMIN_B_SHIFTS }, (_, index) => {
    const openedAt = new Date(start + index * day);
    return {
      organizationId,
      cashRegisterId: registerId,
      openedById: index % 4 === 3 ? adminB.userId : adminA.userId,
      openedAt,
      base: 1000,
      status: 'CLOSED' as const,
      closedAt: new Date(openedAt.getTime() + 3600_000),
      closedById: adminA.userId,
      countedCash: 1000,
      expectedCash: 1000,
      difference: 0,
    };
  });
  // 80 rows: A gets 60 (index % 4 != 3), B gets 20.
  await db.cashShift.createMany({ data });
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

const walk = async (actor: Actor) => {
  const pages: string[][] = [];
  let cursor: string | undefined;
  do {
    const result = await getShiftsForActor(app, actor, { cursor });
    assert.equal(result.status, 200, result.message);
    pages.push(result.data!.items.map((shift) => shift.id));
    cursor = result.data!.nextCursor ?? undefined;
  } while (cursor);
  return pages;
};

test('el propietario llega a los turnos antiguos: más de 50 turnos en dos páginas', async () => {
  const pages = await walk(owner);
  assert.deepEqual(pages.map((page) => page.length), [PAGE, ADMIN_A_SHIFTS + ADMIN_B_SHIFTS - PAGE]);
  const all = pages.flat();
  assert.equal(new Set(all).size, all.length, 'sin repetidos entre páginas');
});

test('el orden es del más reciente al más antiguo a través de las páginas', async () => {
  const ids = (await walk(owner)).flat();
  const rows = await db.cashShift.findMany({ where: { id: { in: ids } }, select: { id: true, openedAt: true } });
  const byId = new Map(rows.map((row) => [row.id, row.openedAt.getTime()]));
  const times = ids.map((id) => byId.get(id)!);
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
});

test('el administrador solo ve los suyos, también paginados', async () => {
  const pagesA = await walk(adminA);
  assert.deepEqual(pagesA.map((page) => page.length), [PAGE, ADMIN_A_SHIFTS - PAGE]);
  const pagesB = await walk(adminB);
  assert.deepEqual(pagesB.map((page) => page.length), [ADMIN_B_SHIFTS]);
  const owners = await db.cashShift.findMany({
    where: { id: { in: [...pagesA.flat(), ...pagesB.flat()] } },
    select: { id: true, openedById: true },
  });
  const byId = new Map(owners.map((row) => [row.id, row.openedById]));
  assert.ok(pagesA.flat().every((id) => byId.get(id) === adminA.userId));
  assert.ok(pagesB.flat().every((id) => byId.get(id) === adminB.userId));
});

test('una página que cierra justo en el límite no ofrece otra', async () => {
  const result = await getShiftsForActor(app, adminB, { limit: ADMIN_B_SHIFTS });
  assert.equal(result.data!.items.length, ADMIN_B_SHIFTS);
  assert.equal(result.data!.nextCursor, null);
});

test('un cursor de otra organización no filtra turnos ajenos', async () => {
  const other = await db.organization.create({ data: { name: `${TAG}-x`, email: `${TAG}-x@pos.test` } });
  try {
    const result = await getShiftsForActor(app, owner, { cursor: other.id });
    assert.notEqual(result.status, 500);
    const ids = (result.data?.items ?? []).map((shift) => shift.id);
    const foreign = await db.cashShift.count({ where: { id: { in: ids }, NOT: { organizationId } } });
    assert.equal(foreign, 0);
  } finally {
    await db.organization.delete({ where: { id: other.id } });
  }
});
