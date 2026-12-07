import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { auth } from '@/lib/auth/better-auth';
import { getCashStatus } from './get-cash-status';
import { getCashFlowReport } from '../reports/financial-reports';
import { ownerDb } from '../../../test/db-clients';

/**
 * #185: the dashboard card counts only collected money. #200: on the day it was
 * paid, as the cash flow report. Runs the real server actions against real PostgreSQL with a real Better Auth session; only
 * `next/headers` is replaced (`pnpm test:db`).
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
const TAG = `ci-185-${Date.now()}`;
const PASSWORD = 'EstadoCaja#2026';
const DAY = '2026-08-10';
const AT = new Date(`${DAY}T10:00:00-05:00`);
const PREVIOUS_DAY = '2026-08-09';
const BEFORE = new Date(`${PREVIOUS_DAY}T10:00:00-05:00`);
// 23:30 in Bogotá is already the next day in UTC.
const LATE = new Date(`${DAY}T23:30:00-05:00`);

let organizationId: string;
let userId: string;
let cashId: string;
let transferId: string;

before(async () => {
  organizationId = (await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } })).id;
  const storeId = (await db.store.create({ data: { organizationId, name: TAG, address: 'Prueba CI' } })).id;
  const email = `${TAG}-owner@pos.test`;
  userId = (await db.user.create({ data: { email, name: TAG, emailVerified: true } })).id;
  await db.account.create({
    data: { userId, providerId: 'credential', accountId: userId, password: await bcrypt.hash(PASSWORD, 4) },
  });
  await db.membership.create({ data: { userId, organizationId, role: 'OWNER' } });
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.185.0.1' },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  assert.equal(res.status, 200, await res.text());
  requestHeaders = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });

  const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT') =>
    (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
  cashId = await method('Efectivo', 'CASH');
  transferId = await method('Transferencia', 'TRANSFER');
  const creditId = await method('Crédito', 'CREDIT');

  const sellerId = (await db.seller.create({ data: { organizationId, name: TAG } })).id;
  const register = await db.cashRegister.create({ data: { organizationId, storeId, name: TAG } });
  const shiftId = (await db.cashShift.create({
    data: { organizationId, cashRegisterId: register.id, openedById: userId, base: 0 },
  })).id;
  type Payment = [methodId: string, amount: number, paidAt?: Date];
  const sell = (n: number, status: 'PAID' | 'PENDING' | 'CANCELLED', total: number, payments: Payment[], soldAt = AT) =>
    db.sale.create({
      data: {
        organizationId, storeId, userId, sellerId, shiftId, saleNumber: `T185-${n}`,
        subtotal: total, total, status, saleDate: soldAt,
        salePayments: {
          create: payments.map(([paymentMethodId, amount, paymentDate = soldAt]) => ({
            paymentMethodId, shiftId, amount, paymentDate,
          })),
        },
      },
    });
  // Payments with the Crédito method come from sales older than #120.
  await sell(1, 'PAID', 20000, [[cashId, 20000]]);
  await sell(2, 'PENDING', 15000, [[creditId, 15000]]);
  await sell(3, 'PENDING', 30000, [[creditId, 30000], [cashId, 10000], [transferId, 5000]]);
  // #200: yesterday's credit sale, with one abono that day and another on DAY.
  await sell(4, 'PENDING', 40000, [[cashId, 3000], [cashId, 7000, LATE]], BEFORE);
  await sell(5, 'CANCELLED', 9000, [[cashId, 9000, AT]], BEFORE);
});

after(async () => {
  await db.salePayment.deleteMany({ where: { sale: { organizationId } } });
  await db.sale.deleteMany({ where: { organizationId } });
  await db.cashShift.deleteMany({ where: { organizationId } });
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.seller.deleteMany({ where: { organizationId } });
  await db.paymentMethod.deleteMany({ where: { organizationId } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.auditLog.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await db.$disconnect();
});

const card = async (day: string) => {
  const result = await getCashStatus(null, day);
  assert.equal(result.status, 200, result.message);
  return result.data?.map((m) => [m.paymentMethodId, m.totalAmount, m.transactionCount, m.percentageOfTotal]);
};

test('#185: un pago con método Crédito no suma en la tarjeta; los abonos sí, por su método', async () => {
  assert.deepEqual(await card(DAY), [
    [cashId, 37000, 3, 88.1],
    [transferId, 5000, 1, 11.9],
  ]);
});

test('#200: un abono a una venta de ayer suma el día en que se pagó, no el de la venta', async () => {
  assert.deepEqual(await card(PREVIOUS_DAY), [[cashId, 3000, 1, 100]]);
});

test('#200: la tarjeta y «Flujo de caja» dan los mismos totales por método en un día', async () => {
  // A method removed after collecting money keeps that money in both screens.
  await db.paymentMethod.update({ where: { id: transferId }, data: { isDeleted: true, deletedAt: new Date() } });
  for (const day of [PREVIOUS_DAY, DAY]) {
    const report = await getCashFlowReport({ startDate: day, endDate: day });
    assert.equal(report.status, 200, report.message);
    const status = await getCashStatus(null, day);
    assert.deepEqual(
      Object.fromEntries(status.data?.map((m) => [m.paymentMethodName, m.totalAmount]) ?? []),
      Object.fromEntries(report.data?.summary.cashByMethod.map((m) => [m.method, m.amount]) ?? []),
      day
    );
  }
});
