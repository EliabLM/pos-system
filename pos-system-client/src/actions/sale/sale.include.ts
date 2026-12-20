import { Prisma } from '@pos/core/prisma/client';
import { adminProductSelect } from '../product/product.include';

export const saleUserSelect = { id: true, name: true, email: true } as const satisfies Prisma.UserSelect;

export const saleSellerSelect = { id: true, name: true } as const satisfies Prisma.SellerSelect;

export const saleProductSelect = adminProductSelect;

export const saleItemOmit = { unitCost: true } as const satisfies Prisma.SaleItemOmit;

export const saleInclude: Prisma.SaleInclude = {
  store: true,
  customer: true,
  user: { select: saleUserSelect },
  seller: { select: saleSellerSelect },
  pendingSale: { select: { id: true } },
  saleItems: {
    where: {
      isDeleted: false,
    },
    omit: saleItemOmit,
    include: {
      product: { select: saleProductSelect },
      unitMeasure: true,
    },
  },
  salePayments: {
    where: {
      isDeleted: false,
    },
    include: {
      paymentMethod: true,
      shift: { select: { status: true, openedById: true } },
    },
  },
  _count: {
    select: {
      saleItems: true,
      salePayments: true,
    },
  },
};
