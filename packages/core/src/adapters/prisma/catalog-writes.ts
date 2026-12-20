import type { Prisma } from '../../generated/prisma/client.js';
import type { PaymentType } from '../../generated/prisma/enums.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import type { AuditEvent } from './audit.js';
import { SELLER_PERSONAL_FIELDS } from './own-seller.js';
import {
  auditCreated,
  auditDeleted,
  auditUpdated,
  inTransaction,
  lockForChange,
  rowValues,
  type LockedTable,
  type WriteDb,
} from './bitacora.js';
import { violatedConstraint } from './violated-constraint.js';

type CatalogWriteDb = WriteDb;
type Tx = Prisma.TransactionClient;

function assertOwner(actor: Actor): void {
  if (actor.role !== 'OWNER') throw new ActorError('FORBIDDEN');
}

const live = (actor: Actor, id: string) => ({ id, organizationId: actor.organizationId, isDeleted: false });

const softDeleted = () => ({ isDeleted: true, deletedAt: new Date() });

const isUniqueViolation = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Error && error.name === 'PrismaClientKnownRequestError' && 'code' in error && error.code === 'P2002';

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

type Entity = 'category' | 'brand' | 'unit_measure' | 'payment_method' | 'seller';

const TABLE: Record<Entity, LockedTable> = {
  category: 'category',
  brand: 'brand',
  unit_measure: 'unitMeasure',
  payment_method: 'paymentMethod',
  seller: 'seller',
};

const event = (entity: Entity, verb: 'created' | 'updated' | 'deleted') => `${entity}.${verb}` as AuditEvent;

const personalOf = (entity: Entity) => ({ personal: entity === 'seller' ? SELLER_PERSONAL_FIELDS : [] });

async function created<Row extends { id: string }>(tx: Tx, actor: Actor, entity: Entity, row: Row): Promise<Row> {
  await auditCreated(
    tx,
    actor,
    event(entity, 'created'),
    { targetType: entity, targetId: row.id },
    rowValues(row),
    personalOf(entity),
  );
  return row;
}

async function locked<Row>(
  tx: Tx,
  actor: Actor,
  entity: Entity,
  id: string,
  message: string,
  read: () => Promise<Row | null>,
): Promise<Row> {
  if (!(await lockForChange(tx, TABLE[entity], actor.organizationId, id))) throw new RuleError('NOT_FOUND', message);
  return found(await read(), message);
}

async function updated<Row extends object>(tx: Tx, actor: Actor, entity: Entity, id: string, before: object, row: Row) {
  await auditUpdated(
    tx,
    actor,
    event(entity, 'updated'),
    { targetType: entity, targetId: id },
    rowValues(before),
    rowValues(row),
    personalOf(entity),
  );
  return row;
}

async function deleted(tx: Tx, actor: Actor, entity: Entity, id: string, before: object): Promise<void> {
  await auditDeleted(tx, actor, event(entity, 'deleted'), { targetType: entity, targetId: id }, rowValues(before), personalOf(entity));
}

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
    inTransaction(db, async (tx) =>
      created(tx, actor, 'category', await tx.category.create({ data: newTaxonomy(actor, input), include: withProductCount })),
    ),
  );
}

const lockedCategory = (tx: Tx, actor: Actor, id: string) =>
  locked(tx, actor, 'category', id, CATEGORY_NOT_FOUND, () => tx.category.findFirst({ where: live(actor, id) }));

export async function updateCategory(db: CatalogWriteDb, actor: Actor, id: string, changes: TaxonomyChanges) {
  assertOwner(actor);
  return unlessDuplicate(duplicateCategory, () =>
    inTransaction(db, async (tx) => {
      const before = await lockedCategory(tx, actor, id);
      const row = await tx.category.update({ where: live(actor, id), data: taxonomyData(changes), include: withProductCount });
      return updated(tx, actor, 'category', id, before, row);
    }),
  );
}

export async function deleteCategory(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await inTransaction(db, async (tx) => {
    const before = await lockedCategory(tx, actor, id);
    await tx.category.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
    await deleted(tx, actor, 'category', id, before);
  });
}

const duplicateBrand = () => 'Ya existe una marca con ese nombre';
const BRAND_NOT_FOUND = 'Marca no encontrada';

export async function createBrand(db: CatalogWriteDb, actor: Actor, input: TaxonomyInput) {
  assertOwner(actor);
  return unlessDuplicate(duplicateBrand, () =>
    inTransaction(db, async (tx) =>
      created(tx, actor, 'brand', await tx.brand.create({ data: newTaxonomy(actor, input), include: withProductCount })),
    ),
  );
}

const lockedBrand = (tx: Tx, actor: Actor, id: string) =>
  locked(tx, actor, 'brand', id, BRAND_NOT_FOUND, () => tx.brand.findFirst({ where: live(actor, id) }));

export async function updateBrand(db: CatalogWriteDb, actor: Actor, id: string, changes: TaxonomyChanges) {
  assertOwner(actor);
  return unlessDuplicate(duplicateBrand, () =>
    inTransaction(db, async (tx) => {
      const before = await lockedBrand(tx, actor, id);
      const row = await tx.brand.update({ where: live(actor, id), data: taxonomyData(changes), include: withProductCount });
      return updated(tx, actor, 'brand', id, before, row);
    }),
  );
}

export async function deleteBrand(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await inTransaction(db, async (tx) => {
    const before = await lockedBrand(tx, actor, id);
    await tx.brand.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
    await deleted(tx, actor, 'brand', id, before);
  });
}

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
    inTransaction(db, async (tx) =>
      created(
        tx,
        actor,
        'payment_method',
        await tx.paymentMethod.create({
          data: {
            name: input.name,
            type: input.type,
            isActive: input.isActive ?? true,
            organizationId: actor.organizationId,
          },
        }),
      ),
    ),
  );
}

const lockedPaymentMethod = (tx: Tx, actor: Actor, id: string) =>
  locked(tx, actor, 'payment_method', id, PAYMENT_METHOD_NOT_FOUND, () =>
    tx.paymentMethod.findFirst({ where: live(actor, id) }),
  );

export async function updatePaymentMethod(
  db: CatalogWriteDb,
  actor: Actor,
  id: string,
  { name, type, isActive }: PaymentMethodChanges,
) {
  assertOwner(actor);
  return unlessDuplicate(duplicatePaymentMethod, () =>
    inTransaction(db, async (tx) => {
      const before = await lockedPaymentMethod(tx, actor, id);
      const row = await tx.paymentMethod.update({
        where: live(actor, id),
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(type !== undefined ? { type } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
      });
      return updated(tx, actor, 'payment_method', id, before, row);
    }),
  );
}

export async function deletePaymentMethod(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await inTransaction(db, async (tx) => {
    const before = await lockedPaymentMethod(tx, actor, id);
    await tx.paymentMethod.update({ where: live(actor, id), data: { ...softDeleted(), isActive: false } });
    await deleted(tx, actor, 'payment_method', id, before);
  });
}

const duplicateSeller = () => 'Ya existe un vendedor con ese nombre';

export const LINKED_SELLER_MESSAGE = 'Los vendedores vinculados a una cuenta se administran desde Usuarios';

export async function createSeller(db: CatalogWriteDb, actor: Actor, input: { name: string }) {
  assertOwner(actor);
  return unlessDuplicate(duplicateSeller, () =>
    inTransaction(db, async (tx) =>
      created(tx, actor, 'seller', await tx.seller.create({ data: { organizationId: actor.organizationId, name: input.name } })),
    ),
  );
}

async function lockedManualSeller(tx: Tx, actor: Actor, id: string) {
  const seller = await locked(tx, actor, 'seller', id, 'Vendedor no encontrado', () =>
    tx.seller.findFirst({ where: live(actor, id) }),
  );
  if (seller.userId) throw new RuleError('FORBIDDEN', LINKED_SELLER_MESSAGE);
  return seller;
}

export async function updateSeller(
  db: CatalogWriteDb,
  actor: Actor,
  id: string,
  { name, isActive }: { name?: string | undefined; isActive?: boolean | undefined },
) {
  assertOwner(actor);
  return unlessDuplicate(duplicateSeller, () =>
    inTransaction(db, async (tx) => {
      const before = await lockedManualSeller(tx, actor, id);
      const row = await tx.seller.update({
        where: live(actor, id),
        data: { ...(name !== undefined ? { name } : {}), ...(isActive !== undefined ? { isActive } : {}) },
      });
      return updated(tx, actor, 'seller', id, before, row);
    }),
  );
}

export async function deleteSeller(db: CatalogWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  await inTransaction(db, async (tx) => {
    const before = await lockedManualSeller(tx, actor, id);
    await tx.seller.update({ where: live(actor, id), data: softDeleted() });
    await deleted(tx, actor, 'seller', id, before);
  });
}

export interface UnitMeasureInput {
  name: string;
  abbreviation: string;
  isActive?: boolean | undefined;
}

export type UnitMeasureChanges = Partial<{ [Key in keyof UnitMeasureInput]: UnitMeasureInput[Key] | undefined }>;

const UNIT_NOT_FOUND = 'Unidad de medida no encontrada';

const duplicateUnit = (constraint: string) =>
  constraint.includes('abbreviation')
    ? 'Ya existe una unidad de medida con esta abreviación'
    : 'Ya existe una unidad de medida con este nombre';

async function assertFreeUnit(
  tx: Tx,
  actor: Actor,
  { name, abbreviation }: UnitMeasureChanges,
  ownId?: string,
): Promise<void> {
  const others = { organizationId: actor.organizationId, isDeleted: false, ...(ownId ? { id: { not: ownId } } : {}) };
  if (name && (await tx.unitMeasure.findFirst({ where: { ...others, name }, select: { id: true } }))) {
    throw new RuleError('CONFLICT', duplicateUnit('name'));
  }
  if (abbreviation && (await tx.unitMeasure.findFirst({ where: { ...others, abbreviation }, select: { id: true } }))) {
    throw new RuleError('CONFLICT', duplicateUnit('abbreviation'));
  }
}

const unitCounts = { _count: { select: { products: true, saleItems: true } } } as const;

export async function createUnitMeasure(db: CatalogWriteDb, actor: Actor, input: UnitMeasureInput) {
  assertOwner(actor);
  return unlessDuplicate(duplicateUnit, () =>
    inTransaction(db, async (tx) => {
      await assertFreeUnit(tx, actor, input);
      const row = await tx.unitMeasure.create({
        data: {
          name: input.name,
          abbreviation: input.abbreviation,
          isActive: input.isActive ?? true,
          organizationId: actor.organizationId,
        },
        include: unitCounts,
      });
      return created(tx, actor, 'unit_measure', row);
    }),
  );
}

const lockedUnitMeasure = (tx: Tx, actor: Actor, id: string) =>
  locked(tx, actor, 'unit_measure', id, UNIT_NOT_FOUND, () => tx.unitMeasure.findFirst({ where: live(actor, id) }));

export async function updateUnitMeasure(db: CatalogWriteDb, actor: Actor, id: string, changes: UnitMeasureChanges) {
  assertOwner(actor);
  const { name, abbreviation, isActive } = changes;
  return unlessDuplicate(duplicateUnit, () =>
    inTransaction(db, async (tx) => {
      const before = await lockedUnitMeasure(tx, actor, id);
      await assertFreeUnit(tx, actor, changes, id);
      const row = await tx.unitMeasure.update({
        where: live(actor, id),
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(abbreviation !== undefined ? { abbreviation } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
      });
      return updated(tx, actor, 'unit_measure', id, before, row);
    }),
  );
}

export async function deleteUnitMeasure(db: CatalogWriteDb, actor: Actor, id: string) {
  assertOwner(actor);
  return inTransaction(db, async (tx) => {
    const before = await lockedUnitMeasure(tx, actor, id);
    const products = await tx.product.count({
      where: { organizationId: actor.organizationId, unitMeasureId: id, isDeleted: false },
    });
    if (products > 0) {
      throw new RuleError(
        'CONFLICT',
        `No se puede eliminar la unidad de medida porque está siendo usada por ${products} producto(s)`,
      );
    }
    const row = await tx.unitMeasure.update({ where: live(actor, id), data: softDeleted() });
    await deleted(tx, actor, 'unit_measure', id, before);
    return row;
  });
}
