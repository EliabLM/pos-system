import { ApiClientError, unwrap } from '@pos/api-client';
import type { ProductRequest, ProductDetail, UpdateProductRequest } from '@pos/dto-types';
import { GENERIC_ERROR_MESSAGE } from '@/constants';

export const CATALOG_PAGE_SIZE = 100;

const IMAGE_PATH = '/api/images/';

export type WebProduct = Omit<ProductDetail, 'imageUrl' | 'createdAt' | 'updatedAt'> & {
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface ProductFilters {
  isActive?: boolean;
  categoryId?: string;
  brandId?: string;
  belowCost?: boolean;
  search?: string;
}

export interface ProductQuery {
  status: 'active' | 'inactive' | 'all';
  search?: string;
  categoryId?: string;
  brandId?: string;
  belowCost?: 'true';
  cursor?: string;
  limit: number;
}

export interface CreateProductInput {
  name: string;
  description?: string | null;
  image?: string | null;
  barcode?: string | null;
  sku?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  unitMeasureId?: string | null;
  costPrice: number;
  salePrice: number;
  minStock?: number;
  currentStock?: number;
  alcoholGrade?: number | null;
  volume?: number | null;
  size?: string | null;
  color?: string | null;
  model?: string | null;
  isActive?: boolean;
}

export type UpdateProductInput = Partial<Omit<CreateProductInput, 'currentStock'>>;

export function toWebProduct({ imageUrl, createdAt, updatedAt, ...product }: ProductDetail): WebProduct {
  return {
    ...product,
    image: imageUrl ? new URL(imageUrl).pathname : null,
    createdAt: new Date(createdAt),
    updatedAt: new Date(updatedAt),
  };
}

export function toStatusQuery(isActive: boolean | undefined): 'active' | 'inactive' | 'all' {
  if (isActive === undefined) return 'all';
  return isActive ? 'active' : 'inactive';
}

export function toProductQuery(filters: ProductFilters | undefined, cursor: string | undefined): ProductQuery {
  const query: ProductQuery = {
    status: toStatusQuery(filters?.isActive),
    search: filters?.search || undefined,
    categoryId: filters?.categoryId,
    brandId: filters?.brandId,
    belowCost: filters?.belowCost ? 'true' : undefined,
    cursor,
    limit: CATALOG_PAGE_SIZE,
  };
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined)) as unknown as ProductQuery;
}

const imageKeyOf = (image: string): string => (image.startsWith(IMAGE_PATH) ? image.slice(IMAGE_PATH.length) : image);

export function toCreateProductRequest({ image, ...product }: CreateProductInput): ProductRequest {
  return { ...product, ...(image ? { imageKey: imageKeyOf(image) } : {}) };
}

export function toUpdateProductRequest({ image, ...changes }: UpdateProductInput): UpdateProductRequest {
  if (image === undefined) return changes;
  return { ...changes, imageKey: image ? imageKeyOf(image) : null };
}

export async function callCatalogApi<Data>(
  request: Promise<{ data?: Data; error?: unknown; response: Response }>,
): Promise<Data> {
  try {
    return await unwrap(request);
  } catch (error) {
    if (error instanceof ApiClientError) throw error;
    throw new Error(GENERIC_ERROR_MESSAGE);
  }
}

export async function fetchAllPages<Item>(
  fetchPage: (cursor: string | undefined) => Promise<{ data: Item[]; pageInfo: { nextCursor: string | null } }>,
): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    items.push(...page.data);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
