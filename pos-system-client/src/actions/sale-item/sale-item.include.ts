import { Prisma } from '@/generated/prisma/client';
import { saleProductSelect } from '../sale/sale.include';

/** Relations returned after a sale-item write. */
export const saleItemInclude: Prisma.SaleItemInclude = {
  sale: {
    select: {
      id: true,
      saleNumber: true,
      total: true,
      status: true,
      saleDate: true,
    },
  },
  product: { select: saleProductSelect },
  unitMeasure: true,
};
