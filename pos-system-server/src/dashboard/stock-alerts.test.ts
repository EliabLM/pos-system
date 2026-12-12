import { describe, expect, it } from 'vitest';
import { getDashboardStockAlerts, type DashboardDb } from '@pos/core/dashboard';

describe('alertas de stock con stock negativo', () => {
  const product = {
    id: 'p1',
    name: 'Cerveza',
    image: null,
    sku: null,
    barcode: null,
    currentStock: -3,
    minStock: 10,
    category: null,
    brand: null,
  };
  const db = {
    product: { fields: { minStock: 'minStock' }, findMany: async () => [product] },
    saleItem: { groupBy: async () => [{ productId: 'p1', _sum: { quantity: 30 } }] },
  } as unknown as DashboardDb;

  it('los días para agotarse son 0, nunca negativos', async () => {
    const [alert] = await getDashboardStockAlerts(db, {
      userId: 'u1',
      organizationId: 'o1',
      role: 'OWNER',
      storeId: null,
    });

    expect(alert).toMatchObject({ currentStock: -3, daysUntilStockout: 0 });
  });
});
