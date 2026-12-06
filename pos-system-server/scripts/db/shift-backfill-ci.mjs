// CC-POS-52 (#101): prueba de `prisma migrate deploy` desde cero con ventas
// previas. Corre SOLO contra una base local descartable (CI o desarrollo).
//
// 1. Crea la base temporal `pos_shift_backfill`.
// 2. Aplica las migraciones anteriores a los turnos (`20261204000000_cash_shifts`).
//    Esa migración rellena un turno por venta y ya está aplicada en producción;
//    `20261205010000_consolidar_turnos_historicos` los une por caja, responsable
//    y jornada (corre igual en una base nueva y en producción).
// 3. Inserta ventas históricas de varias cajas, usuarios y días.
// 4. Aplica el resto de migraciones con `prisma migrate deploy` y comprueba que
//    el relleno dejó un turno cerrado por caja, responsable y jornada
//    (día en America/Bogota), con las ventas y los pagos ligados a él.
//
// Lo ejecuta src/db/shift-backfill.test.ts (en CI con `pnpm test`); a mano:
// DATABASE_URL=postgresql://... node scripts/db/shift-backfill-ci.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const FIRST_SHIFT_MIGRATION = '20261204000000_cash_shifts';
const SCRATCH_DB = 'pos_shift_backfill';
const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const base = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) {
  throw new Error('shift-backfill-ci solo corre contra una base local descartable');
}
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
adminUrl.search = '';
const scratchUrl = new URL(adminUrl);
scratchUrl.pathname = `/${SCRATCH_DB}`;

const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);

const workDir = mkdtempSync(join(tmpdir(), 'shift-backfill-'));
const prisma = (schemaPath) =>
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', schemaPath], {
    cwd: serverDir,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: scratchUrl.toString(), DIRECT_URL: scratchUrl.toString() },
  });

let db = new pg.Client({ connectionString: scratchUrl.toString() });
try {
  // Copia del schema con solo las migraciones anteriores a los turnos.
  const partial = join(workDir, 'prisma');
  mkdirSync(join(partial, 'migrations'), { recursive: true });
  cpSync(join(serverDir, 'prisma', 'schema.prisma'), join(partial, 'schema.prisma'));
  cpSync(join(serverDir, 'prisma', 'migrations', 'migration_lock.toml'), join(partial, 'migrations', 'migration_lock.toml'));
  for (const name of readdirSync(join(serverDir, 'prisma', 'migrations'))) {
    if (name < FIRST_SHIFT_MIGRATION && !name.endsWith('.toml')) {
      cpSync(join(serverDir, 'prisma', 'migrations', name), join(partial, 'migrations', name), { recursive: true });
    }
  }
  prisma(join(partial, 'schema.prisma'));

  await db.connect();
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const org = (await one(`INSERT INTO organizations (name, email, updated_at) VALUES ('Org backfill', 'bf@test.co', now()) RETURNING id`)).id;
  const user1 = (await one(`INSERT INTO users (email, name, updated_at) VALUES ('bf1@test.co', 'Uno', now()) RETURNING id`)).id;
  const user2 = (await one(`INSERT INTO users (email, name, updated_at) VALUES ('bf2@test.co', 'Dos', now()) RETURNING id`)).id;
  const seller = (await one(`INSERT INTO sellers (organization_id, name) VALUES ($1, 'Vendedor') RETURNING id`, [org])).id;
  const methodType = (await one(
    `SELECT e.enumlabel FROM pg_attribute a JOIN pg_enum e ON e.enumtypid = a.atttypid
     WHERE a.attrelid = 'payment_methods'::regclass AND a.attname = 'type' ORDER BY e.enumsortorder LIMIT 1`)).enumlabel;
  const method = (await one(
    `INSERT INTO payment_methods (organization_id, name, type, updated_at)
     VALUES ($1, 'Efectivo', $2, now()) RETURNING id`, [org, methodType])).id;
  const storeA = (await one(`INSERT INTO stores (organization_id, name, address, updated_at) VALUES ($1, 'A', 'x', now()) RETURNING id`, [org])).id;
  const storeB = (await one(`INSERT INTO stores (organization_id, name, address, updated_at) VALUES ($1, 'B', 'x', now()) RETURNING id`, [org])).id;
  // Cada tienda tiene su caja. (Una tienda con ventas y sin caja haría fallar
  // 20261204000000_cash_shifts, que inserta la caja sin `updated_at`; esa
  // migración ya está aplicada en producción y no se edita.)
  await db.query(`DELETE FROM cash_registers WHERE store_id = ANY($1)`, [[storeA, storeB]]);
  const insertRegister = async (store) => (await one(
    `INSERT INTO cash_registers (organization_id, store_id, name, updated_at) VALUES ($1, $2, 'Caja principal', now()) RETURNING id`,
    [org, store])).id;
  const registerA = await insertRegister(storeA);
  const registerB = await insertRegister(storeB);

  // Jornada = día en America/Bogota (UTC-5): 04:30Z del 10 es las 23:30 del 9,
  // y 05:30Z del 10 es las 00:30 del 10, aunque ambas caen el 10 en UTC.
  const sales = [
    ['A-1', storeA, user1, '2026-11-09T15:00:00Z'],
    ['A-2', storeA, user1, '2026-11-09T20:00:00Z'],
    ['A-3', storeA, user1, '2026-11-10T04:30:00Z'],
    ['A-4', storeA, user1, '2026-11-10T05:30:00Z'],
    ['A-5', storeA, user2, '2026-11-09T16:00:00Z'],
    ['A-6', storeA, user2, '2026-11-09T18:00:00Z'],
    ['B-1', storeB, user1, '2026-11-09T16:00:00Z'],
  ];
  for (const [number, store, user, date] of sales) {
    const sale = (await one(
      `INSERT INTO sales (organization_id, store_id, sale_number, user_id, seller_id, subtotal, total, sale_date, updated_at)
       VALUES ($1, $2, $3, $4, $5, 10, 10, $6, now()) RETURNING id`,
      [org, store, number, user, seller, date])).id;
    await db.query(
      `INSERT INTO sale_payments (sale_id, payment_method_id, amount, updated_at) VALUES ($1, $2, 10, now())`,
      [sale, method]);
  }
  await db.end();

  // Migración completa sobre la base con ventas previas.
  prisma(join(serverDir, 'prisma', 'schema.prisma'));

  db = new pg.Client({ connectionString: scratchUrl.toString() });
  await db.connect();
  const rows = (await db.query(
    `SELECT sh.id, sh.cash_register_id, sh.opened_by_id, sh.closed_by_id, sh.status, sh.base,
            sh.opened_at, sh.closed_at, sh.counted_cash, sh.expected_cash, sh.difference,
            count(s.id)::int AS sales, min(s.sale_date) AS first_sale, max(s.sale_date) AS last_sale,
            (SELECT store_id FROM cash_registers WHERE id = sh.cash_register_id) AS store_id
     FROM cash_shifts sh JOIN sales s ON s.shift_id = sh.id
     GROUP BY sh.id ORDER BY sh.opened_at, sh.opened_by_id`)).rows;

  // A/u1/9-nov (3 ventas), A/u1/10-nov (1), A/u2/9-nov (2), B/u1/9-nov (1).
  assert.equal(rows.length, 4, `se esperaban 4 turnos (no ${sales.length}, uno por venta), hay ${rows.length}`);
  assert.deepEqual(rows.map((r) => r.sales).sort(), [1, 1, 2, 3]);
  for (const r of rows) {
    assert.equal(r.status, 'CLOSED');
    assert.equal(Number(r.base), 0);
    assert.equal(Number(r.counted_cash), 0);
    assert.equal(Number(r.expected_cash), 0);
    assert.equal(Number(r.difference), 0);
    assert.equal(r.closed_by_id, r.opened_by_id);
    assert.equal(r.opened_at.getTime(), r.first_sale.getTime());
    assert.equal(r.closed_at.getTime(), r.last_sale.getTime());
  }
  const shiftOf = async (number) =>
    one(`SELECT shift_id, store_id, user_id FROM sales WHERE sale_number = $1`, [number]);
  let shifts;
  shifts = [];
  for (const [n] of sales) shifts.push(await shiftOf(n));
  const [a1, a2, a3, a4, a5, a6, b1] = shifts;
  assert.equal(a1.shift_id, a2.shift_id);
  assert.equal(a1.shift_id, a3.shift_id, 'las 23:30 en Bogotá siguen en la jornada del 9');
  assert.notEqual(a3.shift_id, a4.shift_id, 'las 00:30 en Bogotá abren la jornada del 10');
  assert.equal(a5.shift_id, a6.shift_id);
  assert.notEqual(a1.shift_id, a5.shift_id, 'otro responsable, otro turno');
  assert.notEqual(a1.shift_id, b1.shift_id, 'otra tienda, otro turno');
  const registerOf = async (shiftId) => (await one(`SELECT cash_register_id FROM cash_shifts WHERE id = $1`, [shiftId])).cash_register_id;
  assert.equal(await registerOf(a1.shift_id), registerA);
  assert.equal(await registerOf(b1.shift_id), registerB);

  const orphanPayments = await one(
    `SELECT count(*)::int AS n FROM sale_payments p JOIN sales s ON s.id = p.sale_id WHERE p.shift_id IS DISTINCT FROM s.shift_id`);
  assert.equal(orphanPayments.n, 0, 'cada pago queda en el turno de su venta');
  const disabled = await one(
    `SELECT count(*)::int AS n FROM pg_trigger
     WHERE tgname IN ('cash_shifts_reject_closed_update', 'sales_shift_must_be_open', 'sale_payments_shift_must_be_open')
       AND tgenabled <> 'O'`);
  assert.equal(disabled.n, 0, 'la migración deja activos los triggers de turno cerrado');
  console.log(`OK: ${sales.length} ventas históricas -> ${rows.length} turnos cerrados (caja, responsable y jornada)`);
} finally {
  await db.end().catch(() => {});
  await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`).catch(() => {});
  await admin.end();
  rmSync(workDir, { recursive: true, force: true });
}
