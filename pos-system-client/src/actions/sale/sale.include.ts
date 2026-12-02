import { Prisma } from '@/generated/prisma';

/** Campos del vendedor que salen al navegador: nunca credenciales ni datos de seguridad de la cuenta. */
export const saleUserSelect = { id: true, name: true, email: true } as const satisfies Prisma.UserSelect;

/** El vendedor atribuido no tiene cuenta: solo id y nombre. */
export const saleSellerSelect = { id: true, name: true } as const satisfies Prisma.SellerSelect;

export const saleInclude: Prisma.SaleInclude = {
  store: true,
  customer: true, // Include complete customer data for detail view
  user: { select: saleUserSelect }, // Quién registró la venta
  seller: { select: saleSellerSelect }, // A quién se atribuye
  saleItems: {
    where: {
      isDeleted: false,
    },
    include: {
      product: {
        include: {
          brand: true,
          category: true,
          unitMeasure: true,
        },
      },
      unitMeasure: true,
    },
  },
  salePayments: {
    where: {
      isDeleted: false,
    },
    include: {
      paymentMethod: true,
    },
  },
  _count: {
    select: {
      saleItems: true,
      salePayments: true,
    },
  },
};
