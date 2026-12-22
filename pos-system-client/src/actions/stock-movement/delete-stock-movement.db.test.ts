import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { auth } from '../../../test/api-auth';
import { createStockMovement, deleteStockMovement, getStockMovementById } from './stock-movement.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-696-${Date.now()}`;
const PASSWORD = 'Movimientos#2026';
const NOT_LAST = 'Solo se puede eliminar el último movimiento de stock del producto. Para corregir uno anterior, registra un Ajuste';

let organizationId: string;
const userIds: string[] = [];
const cookies: Record<'OWNER' | 'ADMIN', string> = { OWNER: '', ADMIN: '' };

const signIn = async (role: 'OWNER' | 'ADMIN', ip: string) => {
  const email = `${TAG}-${role}@pos.test`.toLowerCase();
  const user = await db.user.create({ data: { email, name: `${TAG}-${role}`, emailVerified: true } });
  userIds.push(user.id);
  await db.account.create({
    data: { userId: user.id, providerId: 'credential', accountId: user.id, password: await bcrypt.hash(PASSWORD, 4) },
  });
  await db.membership.create({ data: { userId: user.id, organizationId, role } });
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
  );
  assert.equal(response.status, 200, await response.text());
  cookies[role] = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
};

const as = (role: 'OWNER' | 'ADMIN') => {
  request.headers = new Headers({ cookie: cookies[role] });
};

before(async () => {
  organizationId = (await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } })).id;
  await signIn('OWNER', '10.69.6.1');
  await signIn('ADMIN', '10.69.6.2');
});

after(async () => {
  const inOrg = { organizationId };
  await db.auditLog.deleteMany({ where: inOrg });
  await db.stockMovement.deleteMany({ where: inOrg });
  await db.product.deleteMany({ where: inOrg });
  await db.membership.deleteMany({ where: inOrg });
  await db.seller.deleteMany({ where: inOrg });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.organization.delete({ where: { id: organizationId } });
  await db.$disconnect();
});

const productWithEntries = async (label: string, quantities: number[]) => {
  as('OWNER');
  const product = await db.product.create({
    data: { organizationId, name: `${TAG}-${label}`, costPrice: 500, salePrice: 1000, currentStock: 10 },
  });
  const movementIds: string[] = [];
  for (const quantity of quantities) {
    const created = await createStockMovement({ productId: product.id, type: 'IN', quantity });
    assert.equal(created.status, 201, created.message);
    movementIds.push(created.data!.id);
  }
  return { productId: product.id, movementIds };
};

const stockOf = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).currentStock;

const deletions = (targetId: string) =>
  db.auditLog.count({ where: { organizationId, targetId, metadata: { path: ['event'], equals: 'stock_movement.deleted' } } });

test('el propietario borra el último movimiento: el stock vuelve y queda en la Bitácora', async () => {
  const { productId, movementIds } = await productWithEntries('ultimo', [5]);
  const [movementId] = movementIds;

  const detail = await getStockMovementById(movementId!);
  assert.equal(detail.status, 200, detail.message);
  assert.deepEqual(detail.data?.deletion, { allowed: true, reason: null });
  assert.equal(detail.data?.product.name, `${TAG}-ultimo`);
  assert.equal(detail.data?.previousStock, 10);

  const result = await deleteStockMovement(movementId!);

  assert.equal(result.status, 200, result.message);
  assert.deepEqual(result.data, { productId, currentStock: 10 });
  assert.equal(await stockOf(productId), 10);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
  assert.equal(await deletions(movementId!), 1);
});

test('uno que no es el último trae el motivo y no se borra', async () => {
  const { productId, movementIds } = await productWithEntries('antiguo', [5, 3]);
  const [first] = movementIds;

  const detail = await getStockMovementById(first!);
  assert.deepEqual(detail.data?.deletion, { allowed: false, reason: NOT_LAST });

  const result = await deleteStockMovement(first!);

  assert.equal(result.status, 409);
  assert.equal(result.message, NOT_LAST);
  assert.equal(await stockOf(productId), 18);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 2);
  assert.equal(await deletions(first!), 0);
});

test('el administrador no borra ni llamando la acción', async () => {
  const { productId, movementIds } = await productWithEntries('administrador', [2]);
  const [movementId] = movementIds;
  as('ADMIN');

  const result = await deleteStockMovement(movementId!);

  assert.equal(result.status, 403);
  assert.equal(await stockOf(productId), 12);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 1);
});
