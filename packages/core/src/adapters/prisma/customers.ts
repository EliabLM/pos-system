import type { Customer, Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { auditCreated, auditDeleted, auditUpdated, lockForChange, rowValues } from './bitacora.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

type CustomerDb = Pick<PrismaClient, 'customer'>;

export type CustomerStatus = 'active' | 'inactive' | 'all';

export interface CustomerFilters {
  status?: CustomerStatus | undefined;
  search?: string | undefined;
  city?: string | undefined;
  department?: string | undefined;
}

const ACTIVE: Record<CustomerStatus, boolean | undefined> = { active: true, inactive: false, all: undefined };

const isOwner = (actor: Actor) => actor.role === 'OWNER';

const SEARCHED = ['firstName', 'lastName', 'document', 'phone', 'email'] as const;

export function customerWhere(
  actor: Actor,
  filters: CustomerFilters = {},
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Prisma.CustomerWhereInput {
  const owner = isOwner(actor);
  const where: Prisma.CustomerWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: owner && includeDeleted ? undefined : false,
    isActive: owner ? ACTIVE[filters.status ?? 'active'] : true,
  };
  if (filters.city) where.city = filters.city;
  if (filters.department) where.department = filters.department;
  const words = filters.search?.split(/\s+/).filter(Boolean) ?? [];
  if (words.length > 0) {
    where.AND = words.map((word) => ({
      OR: SEARCHED.map((field) => ({ [field]: { contains: word, mode: 'insensitive' as const } })),
    }));
  }
  return where;
}

export interface CustomerListItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  documentType: string | null;
  isActive: boolean;
}

const listSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  document: true,
  documentType: true,
  isActive: true,
} satisfies Prisma.CustomerSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function afterCursor(cursor: string | undefined): Prisma.CustomerWhereInput {
  if (!cursor) return {};
  const [firstName = '', lastName = '', id = ''] = decodeCursor(cursor, 3);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return {
    OR: [
      { firstName: { gt: firstName } },
      { firstName, lastName: { gt: lastName } },
      { firstName, lastName, id: { gt: id } },
    ],
  };
}

export async function listCustomers(
  db: CustomerDb,
  actor: Actor,
  filters: CustomerFilters,
  page: PageRequest,
): Promise<Page<CustomerListItem>> {
  const rows = await db.customer.findMany({
    where: { AND: [customerWhere(actor, filters), afterCursor(page.cursor)] },
    select: listSelect,
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
    take: page.limit + 1,
  });
  return toPage(
    rows,
    page,
    (row) => [row.firstName, row.lastName, row.id],
    (row) => row,
  );
}

export interface CustomerDetail extends CustomerListItem {
  address: string | null;
  city: string | null;
  department: string | null;
}

const detailSelect = {
  ...listSelect,
  address: true,
  city: true,
  department: true,
} satisfies Prisma.CustomerSelect;

export function getCustomerDetail(db: CustomerDb, actor: Actor, id: string): Promise<CustomerDetail | null> {
  return db.customer.findFirst({
    where: { ...customerWhere(actor, { status: 'all' }), id },
    select: detailSelect,
  });
}

export const CUSTOMER_NOT_FOUND_MESSAGE = 'Cliente no encontrado';

export const CUSTOMER_PERSONAL_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'address', 'document'] as const;

export interface CustomerChanges {
  firstName?: string | undefined;
  lastName?: string | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  department?: string | null | undefined;
  document?: string | null | undefined;
  documentType?: string | null | undefined;
  isActive?: boolean | undefined;
}

export type NewCustomer = CustomerChanges & { firstName: string; lastName: string };

type CustomerWriteDb = Pick<PrismaClient, 'customer' | '$transaction'>;

const personal = { personal: CUSTOMER_PERSONAL_FIELDS };
const customerTarget = (id: string) => ({ targetType: 'customer', targetId: id });
const notFound = () => new RuleError('NOT_FOUND', CUSTOMER_NOT_FOUND_MESSAGE);

async function assertUniqueCustomer(
  db: Pick<PrismaClient, 'customer'>,
  actor: Actor,
  fields: { email?: string | null | undefined; document?: string | null | undefined },
  excludeId?: string,
): Promise<void> {
  const who = excludeId ? 'otro cliente' : 'un cliente';
  const scope = { organizationId: actor.organizationId, isDeleted: false, ...(excludeId ? { id: { not: excludeId } } : {}) };
  if (fields.email && (await db.customer.findFirst({ where: { ...scope, email: fields.email }, select: { id: true } }))) {
    throw new RuleError('CONFLICT', `Ya existe ${who} con ese email`);
  }
  if (
    fields.document &&
    (await db.customer.findFirst({ where: { ...scope, document: fields.document }, select: { id: true } }))
  ) {
    throw new RuleError('CONFLICT', `Ya existe ${who} con ese documento`);
  }
}

export async function createCustomer(
  db: CustomerWriteDb,
  actor: Actor,
  input: NewCustomer,
  include?: Prisma.CustomerInclude,
): Promise<Customer> {
  await assertUniqueCustomer(db, actor, input);
  return db.$transaction(async (tx) => {
    const customer: Customer = await tx.customer.create({ data: { ...input, organizationId: actor.organizationId }, include });
    await auditCreated(tx, actor, 'customer.created', customerTarget(customer.id), rowValues(customer), personal);
    return customer;
  });
}

async function changeCustomer(
  db: CustomerWriteDb,
  actor: Actor,
  id: string,
  data: (before: { isActive: boolean }) => Prisma.CustomerUpdateInput,
  include: Prisma.CustomerInclude | undefined,
): Promise<Customer> {
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  return db.$transaction(async (tx) => {
    if (!(await lockForChange(tx, 'customer', actor.organizationId, id))) throw notFound();
    const before = await tx.customer.findFirst({ where });
    if (!before) throw notFound();
    const customer: Customer = await tx.customer.update({ where, data: { ...data(before), updatedAt: new Date() }, include });
    await auditUpdated(
      tx,
      actor,
      'customer.updated',
      customerTarget(id),
      rowValues(before),
      rowValues(customer),
      personal,
    );
    return customer;
  });
}

export async function updateCustomer(
  db: CustomerWriteDb,
  actor: Actor,
  id: string,
  changes: CustomerChanges,
  include?: Prisma.CustomerInclude,
): Promise<Customer> {
  assertOwner(actor);
  const existing = await db.customer.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: { email: true, document: true },
  });
  if (!existing) throw notFound();
  await assertUniqueCustomer(
    db,
    actor,
    {
      email: changes.email !== existing.email ? changes.email : undefined,
      document: changes.document !== existing.document ? changes.document : undefined,
    },
    id,
  );
  return changeCustomer(db, actor, id, () => changes, include);
}

export async function toggleCustomerActive(
  db: CustomerWriteDb,
  actor: Actor,
  id: string,
  include?: Prisma.CustomerInclude,
): Promise<Customer> {
  assertOwner(actor);
  return changeCustomer(db, actor, id, (before) => ({ isActive: !before.isActive }), include);
}

export async function deleteCustomer(db: CustomerWriteDb, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const where = { id, organizationId: actor.organizationId, isDeleted: false };
  await db.$transaction(async (tx) => {
    if (!(await lockForChange(tx, 'customer', actor.organizationId, id))) throw notFound();
    const before = await tx.customer.findFirst({ where, include: { _count: { select: { sales: true } } } });
    if (!before) throw notFound();
    if (before._count.sales > 0) {
      throw new RuleError(
        'INVALID',
        `No se puede eliminar el cliente porque tiene ${before._count.sales} venta(s) asociada(s). Desactívelo en su lugar.`,
      );
    }
    await tx.customer.update({ where, data: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() } });
    await auditDeleted(tx, actor, 'customer.deleted', customerTarget(id), rowValues(before), personal);
  });
}
