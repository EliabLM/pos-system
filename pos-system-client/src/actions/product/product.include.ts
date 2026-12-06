import { Prisma } from '@/generated/prisma';

/** Relations returned with a product after a catalogue or stock write. */
/**
 * Product as a SELLER (non-OWNER member) reads it for selling: no cost, no
 * purchase or stock history and no organization. Explicit `select`, so a new
 * column of `Product` is not exposed until it is added here.
 */
export const sellerProductSelect = {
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

export type SellerProduct = Prisma.ProductGetPayload<{ select: typeof sellerProductSelect }>;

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
