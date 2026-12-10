import type { Prisma, PrismaClient, Product } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { isOrgProductImageKey, keyFromProductImagePath } from '../../domain/image-keys.js';
import { audit } from './audit.js';
import { productInclude } from './products.js';
import { violatedConstraint } from './violated-constraint.js';

/**
 * Writes of products, shared by the web and the API (ADR 0002). The rules live
 * here once:
 * - only the OWNER writes;
 * - only live products of the actor's organization: anything else does not exist;
 * - no two live products of an organization share a SKU or a barcode;
 * - the category, brand, unit measure and image are of the same organization;
 * - a new image is one that is in the storage: no product points at nothing;
 * - the stock is only set when the product is created: afterwards it moves with
 *   stock operations;
 * - a change of price is audited, with the old and the new one, in the same
 *   transaction;
 * - deactivating is `isActive: false`;
 * - an image no product uses any more is deleted from the storage.
 *
 * The input arrives already validated by the entry (lengths, ranges, types).
 * They take the Prisma client of the entry, called after `requireActor()` in
 * the same async chain so the tenant reaches it (#26).
 */
type ProductWriteDb = Pick<PrismaClient, 'product' | 'category' | 'brand' | 'unitMeasure' | '$transaction'>;

/** What the entry looks up and deletes images with: its `ImageStorage`. */
export interface ProductImages {
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

/** What can be edited. A field left out (`undefined`) stays as it is; `null` empties it. */
export interface ProductChanges {
  name?: string | undefined;
  description?: string | null | undefined;
  /** As stored: `/api/images/<key>`. */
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
  /** Stock the product starts with; 0 by default. */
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

/**
 * Only the editable fields that came, whatever else the object carries. A blank
 * barcode or SKU is no code: two products without one must not collide.
 */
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

/** The key of a stored image path, only if the image is of the organization. */
function orgImageKey(image: string, organizationId: string): string | null {
  const key = keyFromProductImagePath(image);
  return key && isOrgProductImageKey(key, organizationId) ? key : null;
}

/** Whether a product of the organization may reference this stored image path. */
export const isOrgProductImage = (image: string, organizationId: string): boolean =>
  orgImageKey(image, organizationId) !== null;

/**
 * A product may only reference an image stored under its own organization, and
 * one that is there. Without a storage (`null`) there is nowhere to look.
 */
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

/**
 * Deletes a stored image only when no product of the organization references it,
 * and never one of another organization. Best effort: a storage that fails does
 * not undo what was already saved.
 */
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

/** No other live product of the organization uses the barcode or the SKU. */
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

/** The category, brand and unit measure belong to the organization and were not deleted. */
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

/**
 * The write, or what the database rejected as a rule: two simultaneous saves of
 * the same code pass the previous check and the unique index stops one (#239).
 * The error is recognised by name: importing its class would pull the Prisma
 * runtime into whoever only needs the rules.
 */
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

/**
 * Creates a product with everything its web detail shows. `images` is where its
 * image must be; `null` when the entry has no storage.
 */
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
    db.product.create({
      data: {
        ...data,
        minStock: data.minStock ?? 0,
        currentStock: input.currentStock ?? 0,
        isActive: data.isActive ?? true,
        organizationId: actor.organizationId,
      },
      include: productInclude,
    }),
  );
}

/**
 * Edits a product: only the fields that come. `images` is where a new image must
 * be and where a replaced one is deleted from; `null` when the entry has no
 * storage.
 */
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

  // Only what changes is checked: a product keeps what it already had.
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

  const changesPrice = data.salePrice !== undefined || data.costPrice !== undefined;
  const updated = await asRule(() =>
    db.$transaction(async (tx) => {
      let before: { salePrice: Prisma.Decimal; costPrice: Prisma.Decimal } | null = null;
      if (changesPrice) {
        // Row lock: the prices read here are the ones this update replaces.
        await tx.$queryRaw`SELECT id FROM products WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid FOR UPDATE`;
        before = await tx.product.findFirstOrThrow({ where, select: { salePrice: true, costPrice: true } });
      }
      const product = await tx.product.update({
        where,
        data: { ...data, updatedAt: new Date() },
        include: productInclude,
      });
      if (before) {
        const oldValues = { salePrice: Number(before.salePrice), costPrice: Number(before.costPrice) };
        const newValues = { salePrice: Number(product.salePrice), costPrice: Number(product.costPrice) };
        if (oldValues.salePrice !== newValues.salePrice || oldValues.costPrice !== newValues.costPrice) {
          await audit(tx, actor, 'product.price_changed', { targetType: 'product', targetId: id, oldValues, newValues });
        }
      }
      return product;
    }),
  );

  // The previous file goes only after the new reference is saved.
  if (imageChanged && images) await discardUnusedProductImage(db, actor, existing.image, images);
  return updated;
}

/**
 * Removes a product that never had a sale or a purchase; one with history is
 * deactivated instead. Soft delete: the row stays.
 */
export async function deleteProduct(
  db: Pick<PrismaClient, 'product' | 'saleItem' | 'purchaseItem'>,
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
  if (sales + purchases > 0) {
    throw new RuleError(
      'CONFLICT',
      `No se puede eliminar el producto. Tiene ${sales + purchases} transacción(es) asociada(s)`,
    );
  }
  await asRule(() =>
    db.product.update({ where, data: { isDeleted: true, deletedAt: new Date(), isActive: false, updatedAt: new Date() } }),
  );
}
