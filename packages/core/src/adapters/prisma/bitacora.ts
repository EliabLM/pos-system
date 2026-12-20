import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import {
  audit,
  auditChanges,
  auditValues,
  type AuditActor,
  type AuditData,
  type AuditDb,
  type AuditEvent,
  type AuditValue,
  type AuditValues,
} from './audit.js';

export type WriteDb = Pick<PrismaClient, '$transaction'> | Prisma.TransactionClient;

export function inTransaction<Result>(
  db: WriteDb,
  work: (tx: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result> {
  return '$transaction' in db ? db.$transaction(work) : work(db);
}

type Lock = (tx: Prisma.TransactionClient, organizationId: string, id: string) => Promise<{ id: string }[]>;

const LOCKS = {
  product: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM products WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  category: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM categories WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  brand: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM brands WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  unitMeasure: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM unit_measures WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  paymentMethod: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM payment_methods WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  seller: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM sellers WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  customer: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM customers WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  supplier: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM suppliers WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  store: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM stores WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  cashRegister: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM cash_registers WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
  systemConfig: (tx, organizationId, id) =>
    tx.$queryRaw`SELECT id::text AS id FROM system_configs WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`,
} satisfies Record<string, Lock>;

export type LockedTable = keyof typeof LOCKS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function lockForChange(
  tx: Prisma.TransactionClient,
  table: LockedTable,
  organizationId: string,
  id: string,
): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows: { id: string }[] = await LOCKS[table](tx, organizationId, id);
  return rows.length > 0;
}

const NOT_DATA = new Set(['id', 'organizationId', 'createdAt', 'updatedAt', 'deletedAt', 'isDeleted']);

const isDecimal = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && typeof (value as { toNumber?: unknown }).toNumber === 'function';

const isPlain = (value: unknown): value is AuditValue =>
  value === null ||
  ['string', 'number', 'boolean'].includes(typeof value) ||
  value instanceof Date ||
  isDecimal(value);

export function rowValues(row: object, omit: readonly string[] = []): AuditValues {
  return Object.fromEntries(
    Object.entries(row).filter(
      ([key, value]) => !NOT_DATA.has(key) && !omit.includes(key) && !(`${key}Id` in row) && isPlain(value),
    ),
  ) as AuditValues;
}

export const HIDDEN_VALUE = '***';

function hide(values: Prisma.InputJsonObject, personal: readonly string[]): Prisma.InputJsonObject {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      personal.includes(key) && value !== null && value !== undefined ? HIDDEN_VALUE : value,
    ]),
  );
}

type Target = Omit<AuditData, 'oldValues' | 'newValues'>;

export interface AuditOptions {
  personal?: readonly string[];
}

export function auditCreated(
  db: AuditDb,
  actor: AuditActor,
  event: AuditEvent,
  target: Target,
  values: AuditValues,
  { personal = [] }: AuditOptions = {},
): Promise<void> {
  return audit(db, actor, event, { ...target, newValues: hide(auditValues(values), personal) });
}

export function auditDeleted(
  db: AuditDb,
  actor: AuditActor,
  event: AuditEvent,
  target: Target,
  values: AuditValues,
  { personal = [] }: AuditOptions = {},
): Promise<void> {
  return audit(db, actor, event, { ...target, oldValues: hide(auditValues(values), personal) });
}

export async function auditUpdated(
  db: AuditDb,
  actor: AuditActor,
  event: AuditEvent,
  target: Target,
  before: AuditValues,
  after: AuditValues,
  { personal = [] }: AuditOptions = {},
): Promise<boolean> {
  const changes = auditChanges(before, after);
  if (!changes) return false;
  await audit(db, actor, event, {
    ...target,
    oldValues: hide(changes.oldValues, personal),
    newValues: hide(changes.newValues, personal),
  });
  return true;
}
