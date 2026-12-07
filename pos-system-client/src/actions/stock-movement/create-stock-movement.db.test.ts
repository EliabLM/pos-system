import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import bcrypt from 'bcrypt';
import { Prisma } from '@/generated/prisma';
import { auth } from '@/lib/auth/better-auth';
import { createStockMovement } from './stock-movement.actions';
import { ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-53 (#104): ajustes de stock que chocan, con la server action real y
 * una sesión real contra PostgreSQL (`pnpm test:db`). Solo se reemplaza
 * `next/headers`, porque aquí no hay una petición de Next.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

let requestHeaders = new Headers();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers') as { headers: () => Promise<Headers> };
nextHeaders.headers = async () => requestHeaders;

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-104-${Date.now()}`;
const PASSWORD = 'Concurrencia#2026';
/** Longer than Prisma's default interactive transaction timeout (5 s). */
const SLOW_LOCK_MS = 6000;

let organizationId: string;
let userId: string;

before(async () => {
  organizationId = (await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } })).id;
  const email = `${TAG}-owner@pos.test`;
  const user = await db.user.create({
    data: { email, name: TAG, emailVerified: true },
  });
  await db.account.create({
    data: { userId: user.id, providerId: 'credential', accountId: user.id, password: await bcrypt.hash(PASSWORD, 4) },
  });
  userId = user.id;
  await db.membership.create({ data: { userId, organizationId, role: 'OWNER' } });

  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.104.0.1' },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
  );
  assert.equal(response.status, 200, await response.text());
  const cookie = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  requestHeaders = new Headers({ cookie });
});

after(async () => {
  const inOrg = { organizationId };
  await db.auditLog.deleteMany({ where: inOrg });
  await db.stockMovement.deleteMany({ where: inOrg });
  await db.product.deleteMany({ where: inOrg });
  await db.membership.deleteMany({ where: inOrg });
  await db.seller.deleteMany({ where: inOrg });
  await db.user.deleteMany({ where: { id: userId } });
  await db.organization.delete({ where: { id: organizationId } });
  await db.$disconnect();
});

const newProduct = async (label: string) =>
  (
    await db.product.create({
      data: { organizationId, name: `${TAG}-${label}`, costPrice: 500, salePrice: 1000, currentStock: 10 },
    })
  ).id;

const lockProduct = (tx: Prisma.TransactionClient, productId: string) =>
  tx.$queryRaw`SELECT 1 FROM products WHERE id = ${productId}::uuid FOR UPDATE`;

/** Resolves once some backend of this database is waiting for a lock. */
const waitForBlockedQuery = async () => {
  for (let attempt = 0; attempt < 200; attempt++) {
    const [{ waiting }] = await db.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (waiting > 0) return;
    await sleep(25);
  }
  throw new Error('ninguna consulta quedó esperando un bloqueo');
};

test('dos ajustes simultáneos sobre un producto ocupado esperan su turno, sin 500', async () => {
  const productId = await newProduct('ocupado');
  let adjustments: ReturnType<typeof createStockMovement>[] = [];

  await db.$transaction(
    async (tx) => {
      await lockProduct(tx, productId);
      adjustments = [7, 4].map((quantity) => createStockMovement({ productId, type: 'ADJUSTMENT', quantity }));
      await sleep(SLOW_LOCK_MS);
    },
    { timeout: SLOW_LOCK_MS * 2 }
  );
  const results = await Promise.all(adjustments);

  assert.deepEqual(results.map((r) => r.status), [201, 201], results.map((r) => r.message).join(' | '));
  const movements = await db.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } });
  assert.equal(movements.length, 2);
  assert.equal(movements[0].previousStock, 10);
  assert.equal(movements[1].previousStock, movements[0].newStock);
  const product = await db.product.findUniqueOrThrow({ where: { id: productId } });
  assert.equal(product.currentStock, movements[1].newStock);
});

test('un ajuste que choca en un bloqueo mutuo responde 409 y no deja cambios', async () => {
  const productId = await newProduct('bloqueo');
  let adjustment: ReturnType<typeof createStockMovement> | undefined;

  // The action locks the product and then needs the user row (foreign key of the
  // movement); this transaction takes them in the opposite order.
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      adjustment = createStockMovement({ productId, type: 'ADJUSTMENT', quantity: 3 });
      await waitForBlockedQuery();
      await lockProduct(tx, productId);
    },
    { timeout: 15000 }
  );
  const result = await adjustment!;

  assert.equal(result.status, 409, result.message);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 10);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
});
