import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ensureOwnSellers } from '@pos/core/own-seller';
import { restoreMember, softDeleteMember } from './membership-lifecycle';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #90: giving a membership up deactivates the seller linked to that account in
 * that organization (it is not deleted, historical sales keep it) and restoring
 * the membership reactivates the SAME seller. Sign-in repair (ensureOwnSellers)
 * neither resurrects it during the baja nor creates a second one afterwards.
 * Runs against real PostgreSQL (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-90-${Date.now()}`;
let organizationId: string;
let otherOrganizationId: string;
let userId: string;
let sellerId: string;
let otherOrgSellerId: string;

before(async () => {
  organizationId = (await db.organization.create({ data: { name: `${TAG}-A`, email: `${TAG}-a@pos.test` } })).id;
  otherOrganizationId = (await db.organization.create({ data: { name: `${TAG}-B`, email: `${TAG}-b@pos.test` } })).id;
  userId = (await db.user.create({ data: { name: `${TAG} Admin`, email: `${TAG}-admin@pos.test` } })).id;
  await db.membership.create({
    data: { userId, organizationId, role: 'ADMIN', status: 'ACTIVE' },
  });
  sellerId = (
    await db.seller.create({ data: { organizationId, userId, name: `${TAG} Admin` } })
  ).id;
  // Same account linked in another organization: the baja must not touch it.
  otherOrgSellerId = (
    await db.seller.create({ data: { organizationId: otherOrganizationId, userId, name: `${TAG} Admin B` } })
  ).id;
});

after(async () => {
  await db.seller.deleteMany({ where: { organizationId: { in: [organizationId, otherOrganizationId] } } });
  await db.membership.deleteMany({ where: { organizationId: { in: [organizationId, otherOrganizationId] } } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.organization.deleteMany({ where: { id: { in: [organizationId, otherOrganizationId] } } });
  await app.$disconnect();
  await db.$disconnect();
});

const linkedSellers = () =>
  db.seller.findMany({ where: { userId, organizationId }, select: { id: true, isActive: true, isDeleted: true, name: true } });

/** Sellers a sale can offer: the quick-sale chip and the read selector. */
const activeSellers = () =>
  db.seller.findMany({ where: { organizationId, isActive: true, isDeleted: false }, select: { id: true } });

test('la baja desactiva el vendedor de la cuenta en su organización, sin borrarlo', async () => {
  await app.$transaction((tx) => softDeleteMember(tx, { userId, organizationId }));

  const membership = await db.membership.findFirstOrThrow({ where: { userId, organizationId } });
  assert.notEqual(membership.deletedAt, null, 'la membresía queda dada de baja');

  const [seller] = await linkedSellers();
  assert.equal(seller.id, sellerId);
  assert.equal(seller.isActive, false);
  assert.equal(seller.isDeleted, false, 'no se borra: el histórico lo conserva');
  assert.equal(seller.name, `${TAG} Admin`, 'el nombre se conserva');

  assert.deepEqual(await activeSellers(), [], 'deja de salir en el chip de venta rápida');

  const otherOrgSeller = await db.seller.findUniqueOrThrow({ where: { id: otherOrgSellerId } });
  assert.equal(otherOrgSeller.isActive, true, 'el vendedor de otra organización no cambia');
});

test('el inicio de sesión no resucita el vendedor de la membresía dada de baja', async () => {
  await ensureOwnSellers(app, userId);

  const sellers = await linkedSellers();
  assert.equal(sellers.length, 1, 'no crea otro vendedor');
  assert.equal(sellers[0].id, sellerId);
  assert.equal(sellers[0].isActive, false, 'sigue desactivado');
});

test('restaurar reactiva el mismo vendedor (mismo id) y no crea otro', async () => {
  await app.$transaction((tx) => restoreMember(tx, { userId, organizationId }));
  await ensureOwnSellers(app, userId);

  const membership = await db.membership.findFirstOrThrow({ where: { userId, organizationId } });
  assert.equal(membership.deletedAt, null);

  const sellers = await linkedSellers();
  assert.equal(sellers.length, 1, 'el único (organización, usuario) impide duplicarlo');
  assert.equal(sellers[0].id, sellerId);
  assert.equal(sellers[0].isActive, true);
  assert.deepEqual(await activeSellers(), [{ id: sellerId }]);
});

test('la FK RESTRICT impide borrar el usuario mientras su vendedor siga ligado', async () => {
  const doomed = await db.user.create({ data: { name: `${TAG} Doomed`, email: `${TAG}-doomed@pos.test` } });
  await db.seller.create({ data: { organizationId, userId: doomed.id, name: `${TAG} Doomed` } });

  await assert.rejects(
    db.user.delete({ where: { id: doomed.id } }),
    (error: unknown) =>
      typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2003',
    'por eso deleteUser responde con un mensaje explícito',
  );

  await db.seller.deleteMany({ where: { userId: doomed.id } });
  await db.user.delete({ where: { id: doomed.id } });
});
