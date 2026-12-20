import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit } from './audit.js';
import { isUniqueViolation } from './unique-violation.js';
import type { ExpenseCategoryItem } from './expenses.js';

export const DUPLICATE_CATEGORY_MESSAGE = 'Ya existe una categoría de gasto con ese nombre';
export const CATEGORY_NOT_FOUND_MESSAGE = 'La categoría de gasto no existe';
export const CATEGORY_NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
export const MAX_CATEGORY_NAME = 100;
const NAME_MESSAGE = 'El nombre de la categoría es requerido';
const NAME_TOO_LONG_MESSAGE = `El nombre no puede superar ${MAX_CATEGORY_NAME} caracteres`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const categoryDeleteBlockedMessage = (name: string, count: number) =>
  `La categoría ${name} tiene ${count} ${count === 1 ? 'gasto' : 'gastos'} y no se puede borrar. ` +
  'Desactívala para que deje de salir al registrar y conserva su historial';

export type CategoryLock = 'share' | 'update';

export async function lockExpenseCategory(
  tx: Prisma.TransactionClient,
  organizationId: string,
  id: string,
  mode: CategoryLock,
): Promise<void> {
  if (!UUID.test(id)) return;
  if (mode === 'share') {
    await tx.$queryRaw`
      SELECT id::text AS id FROM expense_categories
      WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
      FOR SHARE`;
    return;
  }
  await tx.$queryRaw`
    SELECT id::text AS id FROM expense_categories
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
}

function cleanName(value: string): string {
  const name = value.trim();
  if (!name) throw new RuleError('INVALID', NAME_MESSAGE);
  if (name.length > MAX_CATEGORY_NAME) throw new RuleError('INVALID', NAME_TOO_LONG_MESSAGE);
  return name;
}

async function assertNameFree(tx: Prisma.TransactionClient, organizationId: string, name: string, exceptId?: string) {
  const taken = await tx.expenseCategory.findFirst({
    where: {
      organizationId,
      isDeleted: false,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (taken) throw new RuleError('CONFLICT', DUPLICATE_CATEGORY_MESSAGE);
}

async function unlessDuplicate<Row>(write: () => PromiseLike<Row>): Promise<Row> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error)) throw new RuleError('CONFLICT', DUPLICATE_CATEGORY_MESSAGE);
    throw error;
  }
}

const itemSelect = { id: true, name: true, isActive: true } satisfies Prisma.ExpenseCategorySelect;

export async function createExpenseCategory(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: { name: string },
): Promise<ExpenseCategoryItem> {
  assertOwner(actor);
  const { organizationId } = actor;
  const name = cleanName(input.name);
  await assertNameFree(tx, organizationId, name);
  const row = await unlessDuplicate(() => tx.expenseCategory.create({ data: { organizationId, name }, select: itemSelect }));
  await audit(tx, actor, 'expense_category.created', {
    targetType: 'expense_category',
    targetId: row.id,
    newValues: { name, isActive: row.isActive },
  });
  return row;
}

export interface ExpenseCategoryChanges {
  name?: string | undefined;
  isActive?: boolean | undefined;
}

async function lockedCategory(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', CATEGORY_NOT_FOUND_MESSAGE);
  await lockExpenseCategory(tx, actor.organizationId, id, 'update');
  const row = await tx.expenseCategory.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: itemSelect,
  });
  if (!row) throw new RuleError('NOT_FOUND', CATEGORY_NOT_FOUND_MESSAGE);
  return row;
}

export async function updateExpenseCategory(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  changes: ExpenseCategoryChanges,
): Promise<ExpenseCategoryItem> {
  assertOwner(actor);
  if (changes.name === undefined && changes.isActive === undefined) {
    throw new RuleError('INVALID', CATEGORY_NO_CHANGES_MESSAGE);
  }
  const name = changes.name === undefined ? undefined : cleanName(changes.name);
  const current = await lockedCategory(tx, actor, id);
  const renamed = name !== undefined && name !== current.name;
  const toggled = changes.isActive !== undefined && changes.isActive !== current.isActive;
  if (!renamed && !toggled) return current;
  if (renamed) await assertNameFree(tx, actor.organizationId, name, id);

  const row = await unlessDuplicate(() =>
    tx.expenseCategory.update({
      where: { id },
      data: { ...(renamed ? { name } : {}), ...(toggled ? { isActive: changes.isActive } : {}) },
      select: itemSelect,
    }),
  );
  await audit(tx, actor, 'expense_category.updated', {
    targetType: 'expense_category',
    targetId: id,
    oldValues: { ...(renamed ? { name: current.name } : {}), ...(toggled ? { isActive: current.isActive } : {}) },
    newValues: { ...(renamed ? { name: row.name } : {}), ...(toggled ? { isActive: row.isActive } : {}) },
  });
  return row;
}

export async function deleteExpenseCategory(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const current = await lockedCategory(tx, actor, id);
  const expenses = await tx.expense.count({
    where: { organizationId: actor.organizationId, categoryId: id, isDeleted: false },
  });
  if (expenses > 0) throw new RuleError('CONFLICT', categoryDeleteBlockedMessage(current.name, expenses));
  await tx.expenseCategory.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'expense_category.deleted', {
    targetType: 'expense_category',
    targetId: id,
    oldValues: { name: current.name, isActive: current.isActive },
  });
}
