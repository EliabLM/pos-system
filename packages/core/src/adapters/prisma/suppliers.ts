import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';
import { auditCreated, auditDeleted, auditUpdated, lockForChange, rowValues } from './bitacora.js';
import { isUniqueViolation } from './unique-violation.js';

export const SUPPLIER_NOT_FOUND_MESSAGE = 'Proveedor no encontrado';
export const SUPPLIER_HAS_PURCHASES_MESSAGE =
  'No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.';
const DUPLICATE_SUPPLIER_MESSAGE = 'Ya existe un proveedor con esos datos únicos';

const notFound = () => new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);

const supplierInclude = {
  purchases: {
    where: { isDeleted: false },
    select: { id: true, purchaseNumber: true, total: true, status: true, purchaseDate: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 10,
  },
  _count: { select: { purchases: { where: { isDeleted: false } } } },
} satisfies Prisma.SupplierInclude;

export interface SupplierFilters {
  search?: string | undefined;
  isActive?: boolean | undefined;
  city?: string | undefined;
  department?: string | undefined;
}

const SEARCHED = ['name', 'contactName', 'email', 'phone', 'taxId'] as const;

function supplierWhere(actor: Actor, filters: SupplierFilters, includeDeleted = false): Prisma.SupplierWhereInput {
  const where: Prisma.SupplierWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: includeDeleted ? undefined : false,
  };
  if (filters.isActive !== undefined) where.isActive = filters.isActive;
  if (filters.city) where.city = filters.city;
  if (filters.department) where.department = filters.department;
  const { search } = filters;
  if (search) where.OR = SEARCHED.map((field) => ({ [field]: { contains: search, mode: 'insensitive' as const } }));
  return where;
}

export interface SupplierListItem {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  department: string | null;
  taxId: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const listSelect = {
  id: true,
  name: true,
  contactName: true,
  email: true,
  phone: true,
  address: true,
  city: true,
  department: true,
  taxId: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SupplierSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function afterCursor(cursor: string | undefined): Prisma.SupplierWhereInput {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

export async function listSuppliers(
  db: Pick<PrismaClient, 'supplier'>,
  actor: Actor,
  {
    search,
    status = 'active',
    city,
    department,
  }: {
    search?: string | undefined;
    status?: 'active' | 'inactive' | 'all' | undefined;
    city?: string | undefined;
    department?: string | undefined;
  },
  page: PageRequest,
): Promise<Page<SupplierListItem>> {
  assertOwner(actor);
  const isActive = status === 'all' ? undefined : status === 'active';
  const rows = await db.supplier.findMany({
    where: { AND: [supplierWhere(actor, { search, isActive, city, department }), afterCursor(page.cursor)] },
    select: listSelect,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: page.limit + 1,
  });
  return toPage(
    rows,
    page,
    (row) => [row.name, row.id],
    (row) => row,
  );
}

export async function findSuppliers(
  db: Pick<PrismaClient, 'supplier'>,
  actor: Actor,
  filters: SupplierFilters,
  { page, limit, includeDeleted = false }: { page: number; limit: number; includeDeleted?: boolean },
) {
  assertOwner(actor);
  const where = supplierWhere(actor, filters, includeDeleted);
  const [total, suppliers] = await Promise.all([
    db.supplier.count({ where }),
    db.supplier.findMany({
      where,
      include: supplierInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { suppliers, total };
}

export interface SupplierChanges {
  name?: string | undefined;
  contactName?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  department?: string | null | undefined;
  taxId?: string | null | undefined;
  isActive?: boolean | undefined;
}

export type NewSupplier = SupplierChanges & { name: string };

const OPTIONAL = ['contactName', 'email', 'phone', 'address', 'city', 'department', 'taxId'] as const;

function editable(input: SupplierChanges) {
  const data: Partial<Record<(typeof OPTIONAL)[number], string | null>> & { name?: string; isActive?: boolean } = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  for (const field of OPTIONAL) {
    const value = input[field];
    if (value !== undefined) data[field] = blankToNull(value);
  }
  return data;
}

async function assertUnique(
  db: Pick<PrismaClient, 'supplier'>,
  actor: Actor,
  fields: Pick<SupplierChanges, 'email' | 'taxId'>,
  exceptId?: string,
) {
  const who = exceptId ? 'otro proveedor' : 'un proveedor';
  const scope = {
    organizationId: actor.organizationId,
    isDeleted: false,
    ...(exceptId ? { id: { not: exceptId } } : {}),
  };
  const taken = async (where: Prisma.SupplierWhereInput) =>
    (await db.supplier.findFirst({ where: { ...scope, ...where }, select: { id: true } })) !== null;
  if (fields.email && (await taken({ email: fields.email }))) {
    throw new RuleError('CONFLICT', `Ya existe ${who} con ese email`);
  }
  if (fields.taxId && (await taken({ taxId: fields.taxId }))) {
    throw new RuleError('CONFLICT', `Ya existe ${who} con ese NIT/RUC`);
  }
}

type SupplierWriteDb = Pick<PrismaClient, 'supplier' | '$transaction'>;

export const SUPPLIER_PERSONAL_FIELDS = ['contactName', 'email', 'phone'] as const;
const personal = { personal: SUPPLIER_PERSONAL_FIELDS };
const supplierTarget = (id: string) => ({ targetType: 'supplier', targetId: id });

export async function createSupplier(db: SupplierWriteDb, actor: Actor, input: NewSupplier) {
  assertOwner(actor);
  await assertUnique(db, actor, { email: blankToNull(input.email), taxId: blankToNull(input.taxId) });
  try {
    return await db.$transaction(async (tx) => {
      const supplier = await tx.supplier.create({
        data: { ...editable(input), name: input.name, organizationId: actor.organizationId },
        include: supplierInclude,
      });
      await auditCreated(tx, actor, 'supplier.created', supplierTarget(supplier.id), rowValues(supplier), personal);
      return supplier;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_SUPPLIER_MESSAGE);
    throw error;
  }
}

async function findLive(db: Pick<PrismaClient, 'supplier'>, actor: Actor, id: string) {
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.supplier.findFirst({ where, include: { _count: { select: { purchases: { where: { isDeleted: false } } } } } });
  if (!existing) throw notFound();
  return { where, existing };
}

async function changeSupplier(
  db: SupplierWriteDb,
  actor: Actor,
  id: string,
  data: (before: { isActive: boolean }) => Prisma.SupplierUpdateInput,
) {
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  return db.$transaction(async (tx) => {
    if (!(await lockForChange(tx, 'supplier', actor.organizationId, id))) throw notFound();
    const before = await tx.supplier.findFirst({ where });
    if (!before) throw notFound();
    const supplier = await tx.supplier.update({
      where,
      data: { ...data(before), updatedAt: new Date() },
      include: supplierInclude,
    });
    await auditUpdated(
      tx,
      actor,
      'supplier.updated',
      supplierTarget(id),
      rowValues(before),
      rowValues(supplier),
      personal,
    );
    return supplier;
  });
}

export async function updateSupplier(db: SupplierWriteDb, actor: Actor, id: string, changes: SupplierChanges) {
  assertOwner(actor);
  const { existing } = await findLive(db, actor, id);
  const email = blankToNull(changes.email);
  const taxId = blankToNull(changes.taxId);
  await assertUnique(
    db,
    actor,
    { email: email === existing.email ? undefined : email, taxId: taxId === existing.taxId ? undefined : taxId },
    id,
  );
  try {
    return await changeSupplier(db, actor, id, () => editable(changes));
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_SUPPLIER_MESSAGE);
    throw error;
  }
}

export async function toggleSupplierActive(db: SupplierWriteDb, actor: Actor, id: string) {
  assertOwner(actor);
  return changeSupplier(db, actor, id, (before) => ({ isActive: !before.isActive }));
}

export async function deleteSupplier(db: SupplierWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const { where, existing } = await findLive(db, actor, id);
  if (existing._count.purchases > 0) throw new RuleError('INVALID', SUPPLIER_HAS_PURCHASES_MESSAGE);
  await db.$transaction(async (tx) => {
    if (!(await lockForChange(tx, 'supplier', actor.organizationId, id))) throw notFound();
    const before = await tx.supplier.findFirst({ where });
    if (!before) throw notFound();
    await tx.supplier.update({ where, data: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() } });
    await auditDeleted(tx, actor, 'supplier.deleted', supplierTarget(id), rowValues(before), personal);
  });
}
