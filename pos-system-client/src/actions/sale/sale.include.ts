import { Prisma } from '@pos/core/prisma/client';
import { adminProductSelect } from '../product/product.include';

/** Campos del vendedor que salen al navegador: nunca credenciales ni datos de seguridad de la cuenta. */
export const saleUserSelect = { id: true, name: true, email: true } as const satisfies Prisma.UserSelect;

/** El vendedor atribuido no tiene cuenta: solo id y nombre. */
export const saleSellerSelect = { id: true, name: true } as const satisfies Prisma.SellerSelect;

/**
 * Product inside a sale: never its cost (#113). Sales reach every
 * member, so the product uses the same explicit `select` as the ADMIN catalogue;
 * reports that need the cost (profit) query it on their own.
 */
export const saleProductSelect = adminProductSelect;

export const saleInclude: Prisma.SaleInclude = {
  store: true,
  customer: true, // Include complete customer data for detail view
  user: { select: saleUserSelect }, // Quién registró la venta
  seller: { select: saleSellerSelect }, // A quién se atribuye
  // The venta pendiente it came from: only a sale Aprobada sin stock has one (#327).
  pendingSale: { select: { id: true } },
  saleItems: {
    where: {
      isDeleted: false,
    },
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
      // The UI needs the shift of each abono to explain why a closed-shift one is read-only.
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
