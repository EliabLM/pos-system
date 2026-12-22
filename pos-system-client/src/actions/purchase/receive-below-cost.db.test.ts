import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '../../../test/api-auth';
import { createPurchase, receivePurchase } from './purchase.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-659-${Date.now()}`;
let organizationId = '';
let supplierId = '';
let productId = '';

async function signIn(email: string, password: string, ip: string) {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ email, password }),
    }),
  );
  assert.equal(res.status, 200);
  request.headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });
}

before(async () => {
  ({ organizationId } = await db.membership.findFirstOrThrow({
    where: { user: { email: 'propietario@pos.test' } },
    select: { organizationId: true },
  }));
  supplierId = (await db.supplier.create({ data: { organizationId, name: `${TAG} proveedor` } })).id;
  productId = (
    await db.product.create({
      data: { organizationId, name: `${TAG} atún`, costPrice: 1000, salePrice: 1200, currentStock: 10 },
    })
  ).id;
});

after(async () => {
  await db.stockMovement.deleteMany({ where: { productId } });
  await db.purchaseItem.deleteMany({ where: { productId } });
  await db.purchase.deleteMany({ where: { supplierId } });
  await db.supplier.delete({ where: { id: supplierId } });
  await db.product.delete({ where: { id: productId } });
  await db.$disconnect();
});

test('recibir en la web devuelve los productos de la compra que quedaron bajo el costo', async () => {
  await signIn('propietario@pos.test', 'Propietario123!', '10.65.9.0.1');
  const created = await createPurchase(
    { supplierId, notes: null },
    [{ productId, quantity: 10, unitPrice: 2000 }],
  );
  assert.equal(created.status, 201);

  const result = await receivePurchase(created.data?.id ?? '');

  assert.equal(result.status, 200);
  assert.deepEqual(result.data?.belowCost, [
    {
      id: productId,
      name: `${TAG} atún`,
      previousCost: 1000,
      costPrice: 1500,
      salePrice: 1200,
      lossPerUnit: 300,
      alreadyBelowCost: false,
    },
  ]);
});
