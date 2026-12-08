import { Prisma } from '@/generated/prisma/client';

/**
 * Product as an ADMIN (non-OWNER member) reads it for selling: no cost, no
 * purchase or stock history and no organization. Explicit `select`, so a new
 * column of `Product` is not exposed until it is added here.
 */
export const adminProductSelect = {
  id: true,
  organizationId: true,
  name: true,
  description: true,
  image: true,
  barcode: true,
  sku: true,
  categoryId: true,
  brandId: true,
  unitMeasureId: true,
  salePrice: true,
  minStock: true,
  currentStock: true,
  alcoholGrade: true,
  volume: true,
  size: true,
  color: true,
  model: true,
  isActive: true,
  isDeleted: true,
  createdAt: true,
  updatedAt: true,
  brand: true,
  category: true,
  unitMeasure: true,
} satisfies Prisma.ProductSelect;

export type AdminProduct = Prisma.ProductGetPayload<{ select: typeof adminProductSelect }>;

/** Relations returned with a product after a catalogue or stock write. */
export const productInclude: Prisma.ProductInclude = {
  organization: true,
  brand: true,
  category: true,
  unitMeasure: true,
  saleItems: {
    take: 5,
    orderBy: { createdAt: 'desc' },
  },
  purchaseItems: {
    take: 5,
    orderBy: { createdAt: 'desc' },
  },
  stockMovements: {
    take: 5,
    orderBy: { createdAt: 'desc' },
  },
  _count: {
    select: {
      saleItems: true,
      purchaseItems: true,
      stockMovements: true,
    },
  },
};
