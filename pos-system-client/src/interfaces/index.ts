import type { Prisma, Product } from "@pos/core/prisma/client";
import type { WebProduct } from "@/lib/api/catalog";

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

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'ADMIN';
  organizationId: string;
  storeId: string | null;
  organization: { id: string; name: string };
  store: { id: string; name: string } | null;
}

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

export interface StockShortage {
  productId: string;
  productName: string;
  requested: number;
  available: number;
}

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

export type ProductMovement = {
  id: string;
  type: 'IN' | 'OUT' | 'ADJUSTMENT';
  quantity: number;
  reason: string | null;
  createdAt: Date;
};

export type ProductWithIncludes = WebProduct & { costPrice: number; stockMovements?: ProductMovement[] };

export type ProductWithIncludesNumberPrice = WebProduct & { costPrice: number };

export type AdminProductNumberPrice = Omit<WebProduct, 'costPrice' | 'lossPerUnit'>;

export type CatalogProduct = WebProduct;

export const hasProductDetail = (product: CatalogProduct): product is ProductWithIncludesNumberPrice =>
  'costPrice' in product;

export type Metadata = {
  onboardingComplete: boolean
}

export * from './dashboard';

export * from './reports';
