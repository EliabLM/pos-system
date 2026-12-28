import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { createPrismaClient } from '@pos/core/prisma-client';

const local = (value: string | undefined) =>
  ['127.0.0.1', 'localhost'].includes(new URL(value ?? 'postgresql://invalid').hostname);

function assertDisposableDatabase(): void {
  if (process.env.NODE_ENV !== 'test' || !local(process.env.DATABASE_URL) || !local(process.env.DIRECT_URL)) {
    throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
  }
}

export const PASSWORD = 'Registro#2026';
export const APP_HEADERS = { 'expo-origin': 'possystemapp://' };

let ip = 0;
export const nextIp = () => `10.242.${Math.floor(++ip / 250)}.${ip % 250}`;

export const cookieOf = (res: request.Response): string =>
  ([res.headers['set-cookie'] ?? []].flat() as string[]).map((value) => value.split(';')[0]).join('; ');

export async function signIn(app: Express, email: string): Promise<string> {
  const res = await request(app)
    .post('/api/auth/sign-in/email')
    .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp() })
    .send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`sign-in ${res.status}: ${res.text}`);
  return cookieOf(res);
}

export interface Member {
  id: string;
  name: string;
  email: string;
}

export interface Tenant {
  organization: { id: string; name: string };
  store: { id: string; name: string };
  owner: Member;
  admin: Member;
}

export function createTenantFixtures(app: Express) {
  const db = createPrismaClient(process.env.DIRECT_URL);
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const organizationIds: string[] = [];

  async function createUser(label: string): Promise<Member> {
    assertDisposableDatabase();
    const name = `Prueba ${label}`;
    const email = `api-242-${run}-${label}@pos.test`;
    const res = await request(app)
      .post('/api/auth/sign-up/email')
      .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp() })
      .send({ name, email, password: PASSWORD });
    if (res.status !== 200) throw new Error(`sign-up ${res.status}: ${res.text}`);
    const { id } = await db.user.findFirstOrThrow({ where: { email }, select: { id: true } });
    userIds.push(id);
    return { id, name, email };
  }

  async function createTenant(label: string): Promise<Tenant> {
    assertDisposableDatabase();
    const organization = await db.organization.create({
      data: { name: `Organización ${label} ${run}`, slug: `api-242-${run}-${label}`, email: `${label}@pos.test` },
      select: { id: true, name: true },
    });
    organizationIds.push(organization.id);
    const store = await db.store.create({
      data: { organizationId: organization.id, name: `Tienda ${label}`, address: 'Calle 1' },
      select: { id: true, name: true },
    });
    const owner = await createUser(`${label}-propietario`);
    const admin = await createUser(`${label}-administrador`);
    await db.membership.createMany({
      data: [
        { userId: owner.id, organizationId: organization.id, role: 'OWNER' },
        { userId: admin.id, organizationId: organization.id, role: 'ADMIN', defaultStoreId: store.id },
      ],
    });
    return { organization, store, owner, admin };
  }

  async function cleanUp(): Promise<void> {
    await db.noticeDelivery.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
    await db.oauthAccessToken.deleteMany({ where: { userId: { in: userIds } } });
    await db.oauthRefreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await db.oauthConsent.deleteMany({ where: { userId: { in: userIds } } });
    await db.idempotencyKey.deleteMany({ where: { userId: { in: userIds } } });
    await db.pendingSalePayment.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.pendingSaleItem.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.pendingSale.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.cashMovement.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.customerCollectionContact.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.receivableWriteOff.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.paymentReceiptLink.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.paymentReceipt.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.supplierPayment.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.supplierDiscount.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.expense.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.loanDiscount.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.loanPayment.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.loan.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.expenseCategory.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.salePayment.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.customerOpeningBalance.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.saleItem.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.stockMovement.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.sale.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.cashShift.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.seller.deleteMany({ where: { userId: { in: userIds } } });
    await db.membership.deleteMany({ where: { userId: { in: userIds } } });
    await db.session.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.cashRegister.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.paymentMethod.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.seller.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.customer.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.purchaseItem.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.purchase.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.supplier.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.product.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.category.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.brand.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.unitMeasure.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.store.deleteMany({ where: { organizationId: { in: organizationIds } } });
    await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
    await db.$disconnect();
  }

  return { db, createUser, createTenant, cleanUp };
}
