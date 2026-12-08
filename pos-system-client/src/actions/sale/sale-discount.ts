import type { Prisma } from '@pos/core/prisma/client';
import { audit, type AuditActor } from '@pos/core/audit';

/**
 * Audit row of the discounts of a sale (#27): lines sold below the list price.
 * Only the owner can set a price other than the list one (#18). Writes nothing
 * when no line is discounted.
 */
export const auditSaleDiscount = async (
  tx: Prisma.TransactionClient,
  actor: AuditActor,
  sale: { id: string; storeId: string; saleNumber: string },
  lines: { productId: string; quantity: number; listPrice: Prisma.Decimal; unitPrice: Prisma.Decimal }[]
): Promise<void> => {
  const discounted = lines.filter((line) => line.unitPrice.lessThan(line.listPrice));
  if (discounted.length === 0) return;
  await audit(tx, actor, 'sale.discount_applied', {
    targetType: 'sale',
    targetId: sale.id,
    storeId: sale.storeId,
    newValues: {
      saleNumber: sale.saleNumber,
      items: discounted.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        listPrice: Number(line.listPrice),
        unitPrice: Number(line.unitPrice),
      })),
    },
  });
};
