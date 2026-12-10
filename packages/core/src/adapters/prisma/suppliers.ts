import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';
import { isUniqueViolation } from './unique-violation.js';

/**
 * Suppliers, shared by the web and the API (ADR 0002). Administration only:
 * - only the OWNER reads and writes them;
 * - email and tax id are unique among the suppliers of the organization that
 *   were not deleted;
 * - the search looks at name, contact, email, phone and tax id;
 * - a supplier with purchases is deactivated, never deleted.
 */
export const SUPPLIER_NOT_FOUND_MESSAGE = 'Proveedor no encontrado';
const DUPLICATE_SUPPLIER_MESSAGE = 'Ya existe un proveedor con esos datos únicos';

const notFound = () => new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);

/** What the web shows with a supplier: its latest purchases and how many it has. */
const supplierInclude = {
  purchases: {
    where: { isDeleted: false },
    select: { id: true, purchaseNumber: true, total: true, status: true, purchaseDate: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 10,
  },
  _count: { select: { purchases: true } },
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

/** A supplier of a list: who it is and how to reach it. */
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
} satisfies Prisma.SupplierSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Suppliers after the cursor's `[name, id]`: the list is ordered by them. */
function afterCursor(cursor: string | undefined): Prisma.SupplierWhereInput {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

/** One page of the suppliers, by name and id. `active` by default. */
export async function listSuppliers(
  db: Pick<PrismaClient, 'supplier'>,
  actor: Actor,
  { search, status = 'active' }: { search?: string | undefined; status?: 'active' | 'inactive' | 'all' | undefined },
  page: PageRequest,
): Promise<Page<SupplierListItem>> {
  assertOwner(actor);
  const isActive = status === 'all' ? undefined : status === 'active';
  const rows = await db.supplier.findMany({
    where: { AND: [supplierWhere(actor, { search, isActive }), afterCursor(page.cursor)] },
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

/** The suppliers as the web reads them: numbered pages, newest first. */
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

/** Only the fields a person may edit, as they are stored. */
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

export async function createSupplier(db: Pick<PrismaClient, 'supplier'>, actor: Actor, input: NewSupplier) {
  assertOwner(actor);
  await assertUnique(db, actor, { email: blankToNull(input.email), taxId: blankToNull(input.taxId) });
  try {
    return await db.supplier.create({
      data: { ...editable(input), name: input.name, organizationId: actor.organizationId },
      include: supplierInclude,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_SUPPLIER_MESSAGE);
    throw error;
  }
}

async function findLive(db: Pick<PrismaClient, 'supplier'>, actor: Actor, id: string) {
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  const existing = await db.supplier.findFirst({ where, include: { _count: { select: { purchases: true } } } });
  if (!existing) throw notFound();
  return { where, existing };
}

/** Edits, deactivates or reactivates a supplier. */
export async function updateSupplier(
  db: Pick<PrismaClient, 'supplier'>,
  actor: Actor,
  id: string,
  changes: SupplierChanges,
) {
  assertOwner(actor);
  const { where, existing } = await findLive(db, actor, id);
  const email = blankToNull(changes.email);
  const taxId = blankToNull(changes.taxId);
  // Only what changes is checked: an old duplicate does not block editing the rest.
  await assertUnique(
    db,
    actor,
    { email: email === existing.email ? undefined : email, taxId: taxId === existing.taxId ? undefined : taxId },
    id,
  );
  try {
    return await db.supplier.update({
      where,
      data: { ...editable(changes), updatedAt: new Date() },
      include: supplierInclude,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_SUPPLIER_MESSAGE);
    throw error;
  }
}

/** The switch of the web: active becomes inactive and back. */
export async function toggleSupplierActive(db: Pick<PrismaClient, 'supplier'>, actor: Actor, id: string) {
  assertOwner(actor);
  const { where, existing } = await findLive(db, actor, id);
  return db.supplier.update({
    where,
    data: { isActive: !existing.isActive, updatedAt: new Date() },
    include: supplierInclude,
  });
}

/** Deletes (soft) a supplier without purchases. Only the web offers it; the API deactivates. */
export async function deleteSupplier(db: Pick<PrismaClient, 'supplier'>, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const { where, existing } = await findLive(db, actor, id);
  const { purchases } = existing._count;
  if (purchases > 0) {
    throw new RuleError(
      'INVALID',
      `No se puede eliminar el proveedor porque tiene ${purchases} compra(s) asociada(s). Desactívelo en su lugar.`,
    );
  }
  await db.supplier.update({ where, data: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() } });
}
