import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

/**
 * Reads of the customers, shared by the web and the API (ADR 0002). The rules
 * live here once:
 * - only the actor's organization, never what was deleted (an OWNER may ask for it on the web);
 * - an ADMIN only sees active customers (the ones it can sell to); the OWNER picks the status;
 * - the search looks at name, last name, document, phone and email; every word
 *   of it must match one of them, so a full name finds the customer.
 *
 * They take the Prisma client of the entry (`prisma` of `@pos/core/db`), called
 * after `requireActor()` in the same async chain so the tenant reaches it (#26).
 */
type CustomerDb = Pick<PrismaClient, 'customer'>;

/** `active` by default: nobody picks a customer that was taken off. */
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

/** Who the actor may read: the one place that decides it (list, count and detail). */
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

/** A customer of a list: who it is and how to reach it. */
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

/** Customers after the cursor's `[firstName, lastName, id]`: the list is ordered by them. */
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

/** One page of the customers, by first name, last name and id. */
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

/** The detail of a customer: the list item plus where it lives. No balance or history (spec 4). */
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

/** A customer by id, or `null` when the actor's organization has no such readable customer. */
export function getCustomerDetail(db: CustomerDb, actor: Actor, id: string): Promise<CustomerDetail | null> {
  return db.customer.findFirst({
    where: { ...customerWhere(actor, { status: 'all' }), id },
    select: detailSelect,
  });
}
