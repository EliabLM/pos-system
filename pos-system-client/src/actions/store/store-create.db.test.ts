import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createStoreWithDefaultCashRegister, DEFAULT_CASH_REGISTER_NAME } from './store-create';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-38: creating a store leaves its Caja principal, against real
 * PostgreSQL (`pnpm test:db`). Creates its own organization and deletes it at
 * the end.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-76-${Date.now()}`;
let organizationId: string;

before(async () => {
  const org = await db.organization.create({
    data: { name: TAG, email: `${TAG}@pos.test` },
  });
  organizationId = org.id;
});

after(async () => {
  await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS cc76_fail ON cash_registers');
  await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS cc76_fail()');
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

const newStore = (suffix: string) =>
  createStoreWithDefaultCashRegister(app, {
    organizationId,
    name: `${TAG}-${suffix}`,
    address: 'Calle 1',
    saleNumberPrefix: '',
  });

test('crear una tienda deja una Caja principal activa en esa misma tienda', async () => {
  const store = await newStore('ok');

  const registers = await db.cashRegister.findMany({ where: { storeId: store.id } });
  assert.equal(registers.length, 1, 'exactamente una caja');
  assert.equal(registers[0].name, DEFAULT_CASH_REGISTER_NAME);
  assert.equal(registers[0].isActive, true);
  assert.equal(registers[0].organizationId, organizationId);
});

test('si falla la creación de la caja no queda la tienda', async () => {
  await db.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION cc76_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
       IF NEW.name = '${DEFAULT_CASH_REGISTER_NAME}' THEN
         RAISE EXCEPTION 'CC-POS-38 fallo inyectado';
       END IF;
       RETURN NEW;
     END $$`
  );
  await db.$executeRawUnsafe(
    'CREATE TRIGGER cc76_fail BEFORE INSERT ON cash_registers FOR EACH ROW EXECUTE FUNCTION cc76_fail()'
  );
  try {
    await assert.rejects(newStore('falla-caja'));
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS cc76_fail ON cash_registers');
  }

  assert.equal(await db.store.count({ where: { organizationId, name: `${TAG}-falla-caja` } }), 0);
});
