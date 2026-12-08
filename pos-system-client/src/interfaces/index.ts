// Types only (erased): the browser entry has no `Prisma.Decimal` type.
import type { Prisma, Product } from "@/generated/prisma/client";
import type { AdminProduct } from "@/actions/product/product.include";

/**
 * Mapea recursivamente `Prisma.Decimal` → `number` en un tipo Prisma.
 * Las server actions devuelven entidades pasadas por `serializeDecimals`
 * (ver `@/actions/utils`), así que hooks y UI siempre ven `number` para
 * los campos de dinero.
 */
export type Serialized<T> = T extends Prisma.Decimal
  ? number
  : T extends Date
    ? T
    : T extends Array<infer U>
      ? Serialized<U>[]
      : T extends object
        ? { [K in keyof T]: Serialized<T[K]> }
        : T;

export interface TempUser {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  clerkId: string;
  id: string;
  organizationId: string;
}

// Vista compuesta que devuelven las auth actions: identidad global + tenancy
// del membership ACTIVO (D3.3). organizationId null = usuario en onboarding.
export interface User {
  id: string;
  organizationId: string | null;
  storeId: string | null;
  email: string;
  name: string;
  image?: string | null;
  role: string | null;
  emailVerified: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt?: Date;
  organization: Organization | null;
  store: Store | null;
}

export interface Store {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  address: string;
  city: string | null;
  department: string | null;
  phone: string | null;
  saleNumberPrefix: string;
  lastSaleNumber: number;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface Organization {
  id: string;
  clerkOrgId: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  department: string;
  taxId: null;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: null;
}

export interface ActionResponse<T = unknown> {
  status: number;
  message: string;
  data: T | null;
}

/** A product a sale asked more units of than there are (#230). */
export interface StockShortage {
  productId: string;
  productName: string;
  /** Units of the product in the whole sale. */
  requested: number;
  available: number;
}

/** What registering a sale answers: a rejection for stock also says what is short. */
export type CreateSaleResponse<T> = ActionResponse<T> & {
  stockShortages?: StockShortage[];
};

export type CreateProductInput = Omit<
  Product,
  'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'isDeleted' | 'deletedAt' | 'costPrice' | 'salePrice'
> & {
  costPrice: number | string;
  salePrice: number | string;
};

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

export type ProductWithIncludes = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

// Producto (con includes) tal como lo devuelven las actions: todos los
// Prisma.Decimal (precios propios y de saleItems/purchaseItems anidados)
// ya convertidos a number por `serializeDecimals`.
export type ProductWithIncludesNumberPrice = Serialized<ProductWithIncludes>;

// Product as an ADMIN (non-OWNER member) receives it: no cost, purchases, stock movements or organization.
export type AdminProductNumberPrice = Serialized<AdminProduct>;

/** What the catalogue returns: full detail (OWNER) or reduced (ADMIN). */
export type CatalogProduct = ProductWithIncludesNumberPrice | AdminProductNumberPrice;

/** `true` when the product carries the full detail (cost, purchases, stock movements). */
export const hasProductDetail = (product: CatalogProduct): product is ProductWithIncludesNumberPrice =>
  'costPrice' in product;

export type Metadata = {
  onboardingComplete: boolean
}

// Export dashboard interfaces
export * from './dashboard';

// Export reports interfaces
export * from './reports';
