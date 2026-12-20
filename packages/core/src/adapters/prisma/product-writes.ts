import type { Prisma, PrismaClient, Product } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { isOrgProductImageKey, keyFromProductImagePath } from '../../domain/image-keys.js';
import { auditCreated, auditDeleted, auditUpdated, rowValues } from './bitacora.js';
import { productInclude } from './products.js';
import { violatedConstraint } from './violated-constraint.js';

type ProductWriteDb = Pick<PrismaClient, 'product' | 'category' | 'brand' | 'unitMeasure' | '$transaction'>;

export interface ProductImages {
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

export interface ProductChanges {
  name?: string | undefined;
  description?: string | null | undefined;
  image?: string | null | undefined;
  barcode?: string | null | undefined;
  sku?: string | null | undefined;
  categoryId?: string | null | undefined;
  brandId?: string | null | undefined;
  unitMeasureId?: string | null | undefined;
  costPrice?: number | undefined;
  salePrice?: number | undefined;
  minStock?: number | undefined;
  alcoholGrade?: number | null | undefined;
  volume?: number | null | undefined;
  size?: string | null | undefined;
  color?: string | null | undefined;
  model?: string | null | undefined;
  isActive?: boolean | undefined;
}

export interface NewProduct extends ProductChanges {
  name: string;
  costPrice: number;
  salePrice: number;
  currentStock?: number | undefined;
}

export const DUPLICATE_BARCODE_MESSAGE = 'Ya existe un producto con ese código de barras en la organización';
export const DUPLICATE_SKU_MESSAGE = 'Ya existe un producto con ese SKU en la organización';
export const INVALID_IMAGE_MESSAGE = 'La imagen no es válida: sube una imagen de tu organización';
export const MISSING_IMAGE_MESSAGE = 'La imagen no existe: súbela de nuevo';
export const PRODUCT_NOT_FOUND_MESSAGE = 'Producto no encontrado';

const EDITABLE = [
  'name',
  'description',
  'image',
  'barcode',
  'sku',
  'categoryId',
  'brandId',
  'unitMeasureId',
  'costPrice',
  'salePrice',
  'minStock',
  'alcoholGrade',
  'volume',
  'size',
  'color',
  'model',
  'isActive',
] as const satisfies readonly (keyof ProductChanges)[];

function editableData(changes: ProductChanges): ProductChanges {
  const data = Object.fromEntries(
    EDITABLE.filter((field) => changes[field] !== undefined).map((field) => [field, changes[field]]),
  ) as ProductChanges;
  for (const code of ['barcode', 'sku'] as const) {
    if (typeof data[code] === 'string') data[code] = data[code].trim() || null;
  }
  return data;
}

function assertOwner(actor: Actor): void {
  if (actor.role !== 'OWNER') throw new ActorError('FORBIDDEN');
}

function orgImageKey(image: string, organizationId: string): string | null {
  const key = keyFromProductImagePath(image);
  return key && isOrgProductImageKey(key, organizationId) ? key : null;
}

export const isOrgProductImage = (image: string, organizationId: string): boolean =>
  orgImageKey(image, organizationId) !== null;

async function assertUsableImage(
  actor: Actor,
  image: string | null | undefined,
  images: ProductImages | null,
): Promise<void> {
  if (!image) return;
  const key = orgImageKey(image, actor.organizationId);
  if (!key) throw new RuleError('INVALID', INVALID_IMAGE_MESSAGE);
  if (images && !(await images.exists(key))) throw new RuleError('INVALID', MISSING_IMAGE_MESSAGE);
}

export async function discardUnusedProductImage(
  db: Pick<ProductWriteDb, 'product'>,
  actor: Actor,
  image: string | null | undefined,
  images: Pick<ProductImages, 'delete'>,
): Promise<void> {
  assertOwner(actor);
  const key = image ? orgImageKey(image, actor.organizationId) : null;
  if (!image || !key) return;
  try {
    const inUse = await db.product.count({ where: { organizationId: actor.organizationId, image } });
    if (inUse === 0) await images.delete(key);
  } catch (error) {
    console.error('Error deleting product image:', error);
  }
}

async function assertUniqueCodes(
  db: ProductWriteDb,
  actor: Actor,
  codes: Pick<ProductChanges, 'barcode' | 'sku'>,
  excludeId?: string,
): Promise<void> {
  const scope = {
    organizationId: actor.organizationId,
    isDeleted: false,
    ...(excludeId ? { id: { not: excludeId } } : {}),
  };
  const taken = async (where: Prisma.ProductWhereInput) =>
    (await db.product.findFirst({ where: { ...scope, ...where }, select: { id: true } })) !== null;
  if (codes.barcode && (await taken({ barcode: codes.barcode }))) {
    throw new RuleError('CONFLICT', DUPLICATE_BARCODE_MESSAGE);
  }
  if (codes.sku && (await taken({ sku: codes.sku }))) throw new RuleError('CONFLICT', DUPLICATE_SKU_MESSAGE);
}

async function assertReferences(
  db: ProductWriteDb,
  actor: Actor,
  refs: Pick<ProductChanges, 'categoryId' | 'brandId' | 'unitMeasureId'>,
): Promise<void> {
  const where = (id: string) => ({ id, organizationId: actor.organizationId, isDeleted: false });
  const select = { id: true } as const;
  if (refs.categoryId && !(await db.category.findFirst({ where: where(refs.categoryId), select }))) {
    throw new RuleError('INVALID', 'La categoría especificada no existe');
  }
  if (refs.brandId && !(await db.brand.findFirst({ where: where(refs.brandId), select }))) {
    throw new RuleError('INVALID', 'La marca especificada no existe');
  }
  if (refs.unitMeasureId && !(await db.unitMeasure.findFirst({ where: where(refs.unitMeasureId), select }))) {
    throw new RuleError('INVALID', 'La unidad de medida especificada no existe');
  }
}

const productTarget = (id: string) => ({ targetType: 'product', targetId: id });

async function lockProduct(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid FOR UPDATE`;
}

async function asRule<Row>(write: () => PromiseLike<Row>): Promise<Row> {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'PrismaClientKnownRequestError') throw error;
    const { code, meta } = error as Prisma.PrismaClientKnownRequestError;
    if (code === 'P2002') {
      const constraint = violatedConstraint(meta);
      if (constraint.includes('barcode')) throw new RuleError('CONFLICT', DUPLICATE_BARCODE_MESSAGE);
      if (constraint.includes('sku')) throw new RuleError('CONFLICT', DUPLICATE_SKU_MESSAGE);
    }
    if (code === 'P2025') throw new RuleError('NOT_FOUND', PRODUCT_NOT_FOUND_MESSAGE);
    if (code === 'P2003') throw new RuleError('INVALID', 'Una de las referencias especificadas no existe');
    throw error;
  }
}

export async function createProduct(
  db: ProductWriteDb,
  actor: Actor,
  input: NewProduct,
  images: ProductImages | null,
): Promise<Product> {
  assertOwner(actor);
  const data = editableData(input) as NewProduct;
  await assertUsableImage(actor, data.image, images);
  await assertUniqueCodes(db, actor, data);
  await assertReferences(db, actor, data);
  return asRule(() =>
    db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          ...data,
          minStock: data.minStock ?? 0,
          currentStock: input.currentStock ?? 0,
          isActive: data.isActive ?? true,
          organizationId: actor.organizationId,
        },
        include: productInclude,
      });
      await auditCreated(tx, actor, 'product.created', productTarget(product.id), rowValues(product));
      return product;
    }),
  );
}

export async function updateProduct(
  db: ProductWriteDb,
  actor: Actor,
  id: string,
  changes: ProductChanges,
  images: ProductImages | null,
): Promise<Product> {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.product.findFirst({ where });
  if (!existing) throw new RuleError('NOT_FOUND', PRODUCT_NOT_FOUND_MESSAGE);
  const data = editableData(changes);

  const changed = <Field extends 'image' | 'barcode' | 'sku' | 'categoryId' | 'brandId' | 'unitMeasureId'>(
    field: Field,
  ) => (data[field] !== existing[field] ? data[field] : undefined);
  const imageChanged = data.image !== undefined && data.image !== existing.image;
  await assertUsableImage(actor, changed('image'), images);
  await assertUniqueCodes(db, actor, { barcode: changed('barcode'), sku: changed('sku') }, existing.id);
  await assertReferences(db, actor, {
    categoryId: changed('categoryId'),
    brandId: changed('brandId'),
    unitMeasureId: changed('unitMeasureId'),
  });

  const updated = await asRule(() =>
    db.$transaction(async (tx) => {
      await lockProduct(tx, actor, id);
      const before = await tx.product.findFirst({ where });
      if (!before) throw new RuleError('NOT_FOUND', PRODUCT_NOT_FOUND_MESSAGE);
      const product = await tx.product.update({
        where,
        data: { ...data, updatedAt: new Date() },
        include: productInclude,
      });
      await auditUpdated(tx, actor, 'product.updated', productTarget(id), rowValues(before), rowValues(product));
      return product;
    }),
  );

  if (imageChanged && images) await discardUnusedProductImage(db, actor, existing.image, images);
  return updated;
}

export async function deleteProduct(
  db: Pick<PrismaClient, 'product' | 'saleItem' | 'purchaseItem' | '$transaction'>,
  actor: Actor,
  id: string,
): Promise<void> {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  if (!(await db.product.findFirst({ where, select: { id: true } }))) {
    throw new RuleError('NOT_FOUND', PRODUCT_NOT_FOUND_MESSAGE);
  }
  const [sales, purchases] = await Promise.all([
    db.saleItem.count({ where: { productId: id } }),
    db.purchaseItem.count({ where: { productId: id } }),
  ]);
  const transactions = sales + purchases;
  if (transactions > 0) {
    const related = transactions === 1 ? '1 compra o venta asociada' : `${transactions} compras o ventas asociadas`;
    throw new RuleError(
      'CONFLICT',
      `No se puede eliminar el producto porque tiene ${related}. Puedes desactivarlo para que deje de aparecer en las ventas.`,
    );
  }
  await asRule(() =>
    db.$transaction(async (tx) => {
      await lockProduct(tx, actor, id);
      const before = await tx.product.findFirst({ where });
      if (!before) throw new RuleError('NOT_FOUND', PRODUCT_NOT_FOUND_MESSAGE);
      await tx.product.update({
        where,
        data: { isDeleted: true, deletedAt: new Date(), isActive: false, updatedAt: new Date() },
      });
      await auditDeleted(tx, actor, 'product.deleted', productTarget(id), rowValues(before));
    }),
  );
}
