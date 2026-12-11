'use server';

import { webProductImages } from '@/lib/images/product-image-refs';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { RULE_ERROR_STATUS, RuleError } from '@pos/core/errors';
import { MembershipRole, Product } from '@pos/core/prisma/client';
import {
  createProduct as createProductUseCase,
  deleteProduct,
  discardUnusedProductImage,
  isOrgProductImage,
  updateProduct as updateProductUseCase,
} from '@pos/core/product-writes';
import { findProduct, findProducts } from '@pos/core/products';
import {
  ActionResponse,
  CatalogProduct,
  Serialized,
} from '@/interfaces';
import { prisma, serializeDecimals } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import {
  createProductInputSchema,
  productFiltersSchema,
  updateProductInputSchema,
  type CreateProductInput,
  type ProductFiltersInput,
  type UpdateProductInput,
} from './product.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const productNotFound = () => ({ status: 404, message: 'Producto no encontrado', data: null }) as const;
const invalidProductId = () => invalidInput('ID del producto es requerido');

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) {
    // The web has always answered invalid data with a 400.
    const status = error.kind === 'INVALID' ? 400 : RULE_ERROR_STATUS[error.kind];
    return { status, message: error.message, data: null };
  }
  console.error(`Error ${context}:`, error);
  return internalError();
};

/**
 * Discard an image uploaded by the form when the product save fails.
 * Only an OWNER of the owning organization can do it, and only if no product
 * references the image.
 */
export const discardUploadedProductImage = async (imageUrl: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    if (!imageUrl || !isOrgProductImage(imageUrl, actor.organizationId)) {
      return invalidInput('La imagen no es válida');
    }
    await discardUnusedProductImage(prisma, actor, imageUrl, webProductImages);
    return { status: 200, message: 'Imagen descartada', data: null };
  } catch (error) {
    return handleError(error, 'discarding product image');
  }
};

// CREATE. The rules live in the core, shared with the API (ADR 0002).
export const createProduct = async (
  input: CreateProductInput
): Promise<ActionResponse<Serialized<Product> | null>> => {
  // Uploaded image to discard if the save fails.
  let discardImage = async () => {};
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = createProductInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { image } = parsed.data;
    discardImage = () => discardUnusedProductImage(prisma, actor, image, webProductImages);

    const newProduct = await createProductUseCase(prisma, actor, parsed.data, webProductImages);

    return {
      status: 201,
      message: 'Producto creado exitosamente',
      data: serializeDecimals(newProduct),
    };
  } catch (error) {
    await discardImage();
    return handleError(error, 'creating product');
  }
};

// GET MANY. Any member; an ADMIN only sees active, non-deleted products (what it can sell).
export const getProducts = async (
  filters?: ProductFiltersInput,
  includeDeleted: boolean = false
): Promise<ActionResponse<CatalogProduct[] | null>> => {
  try {
    const actor = await requireActor();
    const parsed = productFiltersSchema.safeParse(filters);
    if (!parsed.success) return invalidInput('Filtros inválidos');
    const { isActive, ...filtersRest } = parsed.data ?? {};
    const status = isActive === undefined ? 'all' : isActive ? 'active' : 'inactive';
    // The rules of the catalogue (tenant, what an ADMIN may see, search, cost) live in the core.
    const products = await findProducts(prisma, actor, { ...filtersRest, status }, { includeDeleted });

    return {
      status: 200,
      message: 'Productos obtenidos exitosamente',
      data: serializeDecimals(products) as unknown as CatalogProduct[],
    };
  } catch (error) {
    return handleError(error, 'fetching products');
  }
};

// GET ONE (product detail, OWNER)
export const getProductById = async (
  productId: string
): Promise<ActionResponse<Serialized<Product> | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(productId);
    if (!id.success) return invalidProductId();

    const product = await findProduct(prisma, actor, id.data);
    if (!product) return productNotFound();

    return {
      status: 200,
      message: 'Producto obtenido exitosamente',
      data: serializeDecimals(product) as unknown as Serialized<Product>,
    };
  } catch (error) {
    return handleError(error, 'fetching product');
  }
};

// UPDATE
export const updateProduct = async (
  productId: string,
  input: UpdateProductInput
): Promise<ActionResponse<Serialized<Product> | null>> => {
  // Newly uploaded image to discard if the update fails (never the one in use).
  let discardImage = async () => {};
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(productId);
    if (!id.success) return invalidProductId();
    const parsed = updateProductInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { image } = parsed.data;
    discardImage = () => discardUnusedProductImage(prisma, actor, image, webProductImages);

    const updatedProduct = await updateProductUseCase(prisma, actor, id.data, parsed.data, webProductImages);

    return {
      status: 200,
      message: 'Producto actualizado exitosamente',
      data: serializeDecimals(updatedProduct),
    };
  } catch (error) {
    await discardImage();
    return handleError(error, 'updating product');
  }
};

// SOFT DELETE
export const softDeleteProduct = async (productId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const id = idSchema.safeParse(productId);
    if (!id.success) return invalidProductId();

    await deleteProduct(prisma, actor, id.data);

    return { status: 200, message: 'Producto eliminado (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting product');
  }
};
