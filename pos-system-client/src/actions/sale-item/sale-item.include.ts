import { Prisma } from '@/generated/prisma';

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
  product: {
    include: {
      brand: true,
      category: true,
      unitMeasure: true,
    },
  },
  unitMeasure: true,
};
