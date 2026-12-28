import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { OWNER, loginUI } from './fixtures/auth';

const db = createPrismaClient();
const productIds: string[] = [];
test.afterAll(async () => {
  await db.product.updateMany({ where: { id: { in: productIds } }, data: { isDeleted: true, deletedAt: new Date() } });
  await db.$disconnect();
});

test('P0 ventas vencidas: la dirección abre el filtro, el total suma el saldo del cliente y sin sesión vuelve a la misma vista', async ({
  page,
}) => {
  const organization = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const seller = await db.seller.findFirstOrThrow({ where: { organizationId: organization.id, isDeleted: false } });
  const cash = await db.paymentMethod.findFirstOrThrow({
    where: { organizationId: organization.id, type: 'CASH', isDeleted: false },
  });
  const tag = Date.now();
  const customer = await db.customer.create({
    data: { organizationId: organization.id, firstName: `Marta${tag}`, lastName: 'Vencida' },
  });
  const product = await db.product.create({
    data: { organizationId: organization.id, name: `Arroz vencido ${tag}`, costPrice: 1000, salePrice: 2500, currentStock: 100 },
  });
  productIds.push(product.id);

  await page.goto('/dashboard/sales?status=OVERDUE');
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Fdashboard%2Fsales%3Fstatus%3DOVERDUE/);
  await expect(page.getByText('Después de entrar verás tus ventas vencidas.')).toBeVisible();

  await loginUI(page, OWNER);
  const sell = async (dueDate: string, quantity: number, paid: number) => {
    const response = await page.request.post('/api/v1/sales', {
      headers: { 'Idempotency-Key': randomUUID() },
      data: {
        sellerId: seller.id,
        customerId: customer.id,
        status: 'CREDIT',
        dueDate,
        saleDate: '2026-01-05T10:00:00-05:00',
        items: [{ productId: product.id, quantity }],
        payments: paid > 0 ? [{ paymentMethodId: cash.id, amount: paid }] : [],
      },
    });
    expect(response.status()).toBe(201);
  };
  await sell('2026-01-20', 4, 3000);
  await sell('2026-01-25', 2, 0);
  await sell('2999-01-01', 8, 0);

  await page.goto('/dashboard/sales?status=OVERDUE');
  await expect(page.getByLabel('Estado')).toContainText('Vencida');
  await expect(page.getByTestId('overdue-total')).toBeVisible();

  await page.getByLabel('Cliente').click();
  await page.getByRole('option', { name: `Marta${tag} Vencida` }).click();
  await expect(page.getByTestId('overdue-total')).toHaveText('$ 12.000');
  await expect(page.getByTestId('overdue-counts')).toHaveText('2 ventas de 1 cliente');
  await expect(page.getByText('Debe $7.000 · venció el 20 ene')).toBeVisible();

  await page.getByLabel('Estado').click();
  await page.getByRole('option', { name: 'Pagada' }).click();
  await expect(page.getByTestId('overdue-total')).toHaveCount(0);
});
