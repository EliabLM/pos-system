import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { PaymentType } from '../../generated/prisma/enums.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { violatedConstraint } from './violated-constraint.js';

/**
 * Writes of the simple catalogues (categories, brands, payment methods, sellers
 * and unit measures), shared by the web and the API (ADR 0002). The rules live
 * here once:
 * - only the OWNER writes;
 * - only live rows of the actor's organization: anything else does not exist;
 * - a name the organization already uses is a conflict (so is the abbreviation
 *   of a unit measure);
 * - deactivating is `isActive: false`; deleting never removes the row.
 *
 * The input arrives already validated by the entry (lengths, blanks, types).
 * They take the Prisma client of the entry, called after `requireActor()` in
 * the same async chain so the tenant reaches it (#26).
 */
type CatalogWriteDb = Pick<
  PrismaClient,
  'category' | 'brand' | 'paymentMethod' | 'seller' | 'unitMeasure' | 'product'
>;

function assertOwner(actor: Actor): void {
  if (actor.role !== 'OWNER') throw new ActorError('FORBIDDEN');
}

const live = (actor: Actor, id: string) => ({ id, organizationId: actor.organizationId, isDeleted: false });

const softDeleted = () => ({ isDeleted: true, deletedAt: new Date() });

/** By name: importing the class would pull the Prisma runtime into whoever only needs the rules. */
const isUniqueViolation = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Error && error.name === 'PrismaClientKnownRequestError' && 'code' in error && error.code === 'P2002';

/** The write, or the conflict `message` names for the unique index it broke. */
async function unlessDuplicate<Row>(
  message: (constraint: string) => string,
  write: () => PromiseLike<Row>,
): Promise<Row> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new RuleError('CONFLICT', message(violatedConstraint(error.meta)));
    }
    throw error;
  }
}

function found<Row>(row: Row | null, message: string): Row {
  if (!row) throw new RuleError('NOT_FOUND', message);
  return row;
}

// Categories and brands

export interface TaxonomyInput {
  name: string;
  description?: string | null | undefined;
  isActive?: boolean | undefined;
}

export type TaxonomyChanges = Partial<{ [Key in keyof TaxonomyInput]: TaxonomyInput[Key] | undefined }>;

const withProductCount = { _count: { select: { products: true } } } as const;

const newTaxonomy = (actor: Actor, input: TaxonomyInput) => ({
  name: input.name,
  description: input.description ?? null,
  isActive: input.isActive ?? true,
  organizationId: actor.organizationId,
});

/** Only the editable fields; what is `undefined` stays as it is. */
const taxonomyData = ({ name, description, isActive }: TaxonomyChanges) => ({
  ...(name !== undefined ? { name } : {}),
  ...(description !== undefined ? { description } : {}),
  ...(isActive !== undefined ? { isActive } : {}),
});

const duplicateCategory = () => 'Ya existe una categoría con ese nombre';
const CATEGORY_NOT_FOUND = 'Categoría no encontrada';

export async function createCategory(db: CatalogWriteDb, actor: Actor, input: TaxonomyInput) {
  assertOwner(actor);
  return unlessDuplicate(duplicateCategory, () =>
    db.category.create({ data: newTaxonomy(actor, input), include: withProductCount }),
  );
}

async function requireCategory(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  found(await db.category.findFirst({ where: live(actor, id), select: { id: true } }), CATEGORY_NOT_FOUND);
}

export async function updateCategory(db: CatalogWriteDb, actor: Actor, id: string, changes: TaxonomyChanges) {
  assertOwner(actor);
  await requireCategory(db, actor, id);
  return unlessDuplicate(duplicateCategory, () =>
    db.category.update({ where: live(actor, id), data: taxonomyData(changes), include: withProductCount }),
  );
}

export async function deleteCategory(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await requireCategory(db, actor, id);
  await db.category.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
}

const duplicateBrand = () => 'Ya existe una marca con ese nombre';
const BRAND_NOT_FOUND = 'Marca no encontrada';

export async function createBrand(db: CatalogWriteDb, actor: Actor, input: TaxonomyInput) {
  assertOwner(actor);
  return unlessDuplicate(duplicateBrand, () =>
    db.brand.create({ data: newTaxonomy(actor, input), include: withProductCount }),
  );
}

async function requireBrand(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  found(await db.brand.findFirst({ where: live(actor, id), select: { id: true } }), BRAND_NOT_FOUND);
}

export async function updateBrand(db: CatalogWriteDb, actor: Actor, id: string, changes: TaxonomyChanges) {
  assertOwner(actor);
  await requireBrand(db, actor, id);
  return unlessDuplicate(duplicateBrand, () =>
    db.brand.update({ where: live(actor, id), data: taxonomyData(changes), include: withProductCount }),
  );
}

export async function deleteBrand(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await requireBrand(db, actor, id);
  await db.brand.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
}

// Payment methods

export interface PaymentMethodInput {
  name: string;
  type: PaymentType;
  isActive?: boolean | undefined;
}

export type PaymentMethodChanges = Partial<{ [Key in keyof PaymentMethodInput]: PaymentMethodInput[Key] | undefined }>;

const duplicatePaymentMethod = () => 'Ya existe un método de pago con ese nombre';
const PAYMENT_METHOD_NOT_FOUND = 'Método de pago no encontrado';

export async function createPaymentMethod(db: CatalogWriteDb, actor: Actor, input: PaymentMethodInput) {
  assertOwner(actor);
  return unlessDuplicate(duplicatePaymentMethod, () =>
    db.paymentMethod.create({
      data: {
        name: input.name,
        type: input.type,
        isActive: input.isActive ?? true,
        organizationId: actor.organizationId,
      },
    }),
  );
}

async function requirePaymentMethod(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  found(await db.paymentMethod.findFirst({ where: live(actor, id), select: { id: true } }), PAYMENT_METHOD_NOT_FOUND);
}

export async function updatePaymentMethod(
  db: CatalogWriteDb,
  actor: Actor,
  id: string,
  { name, type, isActive }: PaymentMethodChanges,
) {
  assertOwner(actor);
  await requirePaymentMethod(db, actor, id);
  return unlessDuplicate(duplicatePaymentMethod, () =>
    db.paymentMethod.update({
      where: live(actor, id),
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(type !== undefined ? { type } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
    }),
  );
}

export async function deletePaymentMethod(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await requirePaymentMethod(db, actor, id);
  await db.paymentMethod.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
}

// Sellers (#75)

const duplicateSeller = () => 'Ya existe un vendedor con ese nombre';

export const LINKED_SELLER_MESSAGE = 'Los vendedores vinculados a una cuenta se administran desde Usuarios';

export async function createSeller(db: CatalogWriteDb, actor: Actor, input: { name: string }) {
  assertOwner(actor);
  return unlessDuplicate(duplicateSeller, () =>
    db.seller.create({ data: { organizationId: actor.organizationId, name: input.name } }),
  );
}

/** A seller the owner manages here: not the one of an account. */
async function requireManualSeller(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  const seller = found(
    await db.seller.findFirst({ where: live(actor, id), select: { id: true, userId: true } }),
    'Vendedor no encontrado',
  );
  if (seller.userId) throw new RuleError('FORBIDDEN', LINKED_SELLER_MESSAGE);
}

export async function updateSeller(
  db: CatalogWriteDb,
  actor: Actor,
  id: string,
  { name, isActive }: { name?: string | undefined; isActive?: boolean | undefined },
) {
  assertOwner(actor);
  await requireManualSeller(db, actor, id);
  return unlessDuplicate(duplicateSeller, () =>
    db.seller.update({
      where: live(actor, id),
      data: { ...(name !== undefined ? { name } : {}), ...(isActive !== undefined ? { isActive } : {}) },
    }),
  );
}

/** Past sales keep the seller (name and seller report). */
export async function deleteSeller(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await requireManualSeller(db, actor, id);
  await db.seller.update({ where: live(actor, id), data: softDeleted() });
}

// Unit measures

export interface UnitMeasureInput {
  name: string;
  abbreviation: string;
  isActive?: boolean | undefined;
}

export type UnitMeasureChanges = Partial<{ [Key in keyof UnitMeasureInput]: UnitMeasureInput[Key] | undefined }>;

const UNIT_NOT_FOUND = 'Unidad de medida no encontrada';

/** The index a concurrent write broke says which of the two is taken. */
const duplicateUnit = (constraint: string) =>
  constraint.includes('abbreviation')
    ? 'Ya existe una unidad de medida con esta abreviación'
    : 'Ya existe una unidad de medida con este nombre';

/** Name and abbreviation are unique among the organization's live units. */
async function assertFreeUnit(
  db: CatalogWriteDb,
  actor: Actor,
  { name, abbreviation }: UnitMeasureChanges,
  ownId?: string,
): Promise<void> {
  const others = { organizationId: actor.organizationId, isDeleted: false, ...(ownId ? { id: { not: ownId } } : {}) };
  if (name && (await db.unitMeasure.findFirst({ where: { ...others, name }, select: { id: true } }))) {
    throw new RuleError('CONFLICT', duplicateUnit('name'));
  }
  if (abbreviation && (await db.unitMeasure.findFirst({ where: { ...others, abbreviation }, select: { id: true } }))) {
    throw new RuleError('CONFLICT', duplicateUnit('abbreviation'));
  }
}

const unitCounts = { _count: { select: { products: true, saleItems: true } } } as const;

export async function createUnitMeasure(db: CatalogWriteDb, actor: Actor, input: UnitMeasureInput) {
  assertOwner(actor);
  await assertFreeUnit(db, actor, input);
  return unlessDuplicate(duplicateUnit, () =>
    db.unitMeasure.create({
      data: {
        name: input.name,
        abbreviation: input.abbreviation,
        isActive: input.isActive ?? true,
        organizationId: actor.organizationId,
      },
      include: unitCounts,
    }),
  );
}

async function requireUnitMeasure(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  found(await db.unitMeasure.findFirst({ where: live(actor, id), select: { id: true } }), UNIT_NOT_FOUND);
}

export async function updateUnitMeasure(db: CatalogWriteDb, actor: Actor, id: string, changes: UnitMeasureChanges) {
  assertOwner(actor);
  await requireUnitMeasure(db, actor, id);
  await assertFreeUnit(db, actor, changes, id);
  const { name, abbreviation, isActive } = changes;
  return unlessDuplicate(duplicateUnit, () =>
    db.unitMeasure.update({
      where: live(actor, id),
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(abbreviation !== undefined ? { abbreviation } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
    }),
  );
}

/** Only a unit measure no live product uses can be deleted. */
export async function deleteUnitMeasure(db: CatalogWriteDb, actor: Actor, id: string) {
  assertOwner(actor);
  await requireUnitMeasure(db, actor, id);
  const products = await db.product.count({
    where: { organizationId: actor.organizationId, unitMeasureId: id, isDeleted: false },
  });
  if (products > 0) {
    throw new RuleError(
      'CONFLICT',
      `No se puede eliminar la unidad de medida porque está siendo usada por ${products} producto(s)`,
    );
  }
  return db.unitMeasure.update({ where: live(actor, id), data: softDeleted() });
}
