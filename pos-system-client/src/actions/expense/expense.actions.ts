'use server';

import { InvalidCursorError } from '@pos/core/pagination';
import {
  deleteExpense as removeExpense,
  listExpenseCategories,
  listExpenses,
  recordExpense,
  updateExpense as changeExpense,
  type ExpenseCategoryItem,
  type ExpenseCategoryStatus,
  type ExpensePage,
  type ExpenseView,
} from '@pos/core/expenses';
import {
  createExpenseCategory as addCategory,
  deleteExpenseCategory as removeCategory,
  updateExpenseCategory as changeCategory,
} from '@pos/core/expense-categories';
import { MembershipRole } from '@pos/core/prisma/client';
import type { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { isTransactionConflict, ruleResponse, TRANSACTION_OPTIONS, transactionConflictResponse } from '../transaction-errors';
import {
  expenseCategoryChangesSchema,
  expenseCategoryNameSchema,
  expenseCategoryStatusSchema,
  expenseFiltersSchema,
  recordExpenseSchema,
  updateExpenseSchema,
  type ExpenseCategoryChangesInput,
  type ExpenseFiltersInput,
  type RecordExpenseInput,
  type UpdateExpenseInput,
} from './expense.schemas';

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;
const PAGE_SIZE = 100;
const CATEGORY_PAGE = 100;

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error) ?? ruleResponse(error);
  if (denied) return denied;
  if (error instanceof InvalidCursorError) return invalidInput(error.message);
  if (isTransactionConflict(error)) return transactionConflictResponse();
  console.error(`Error ${context}:`, error);
  return internalError();
};

export const createExpense = async (input: RecordExpenseInput): Promise<ActionResponse<ExpenseView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = recordExpenseSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const expense = await prisma.$transaction((tx) => recordExpense(tx, actor, parsed.data), TRANSACTION_OPTIONS);
    return { status: 201, message: 'Gasto registrado', data: expense };
  } catch (error) {
    return handleError(error, 'recording expense');
  }
};

export const updateExpense = async (
  id: string,
  changes: UpdateExpenseInput,
): Promise<ActionResponse<ExpenseView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) return invalidInput(firstIssue(parsedId.error));
    const parsed = updateExpenseSchema.safeParse(changes);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const expense = await prisma.$transaction((tx) => changeExpense(tx, actor, parsedId.data, parsed.data), TRANSACTION_OPTIONS);
    return { status: 200, message: 'Gasto actualizado', data: expense };
  } catch (error) {
    return handleError(error, 'updating expense');
  }
};

export const deleteExpense = async (id: string): Promise<ActionResponse<{ id: string } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) return invalidInput(firstIssue(parsedId.error));
    await prisma.$transaction((tx) => removeExpense(tx, actor, parsedId.data), TRANSACTION_OPTIONS);
    return { status: 200, message: 'Gasto borrado', data: { id: parsedId.data } };
  } catch (error) {
    return handleError(error, 'deleting expense');
  }
};

export const getExpenses = async (filters?: ExpenseFiltersInput): Promise<ActionResponse<ExpensePage | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = expenseFiltersSchema.safeParse(filters);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { cursor, limit = PAGE_SIZE, ...where } = parsed.data ?? {};
    const page = await listExpenses(prisma, actor, where, { cursor, limit });
    return { status: 200, message: 'Gastos obtenidos', data: page };
  } catch (error) {
    return handleError(error, 'listing expenses');
  }
};

export const getExpenseCategories = async (
  status?: ExpenseCategoryStatus,
): Promise<ActionResponse<ExpenseCategoryItem[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = expenseCategoryStatusSchema.safeParse(status);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const categories: ExpenseCategoryItem[] = [];
    let cursor: string | undefined;
    do {
      const page = await listExpenseCategories(prisma, actor, { status: parsed.data }, { cursor, limit: CATEGORY_PAGE });
      categories.push(...page.data);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { status: 200, message: 'Categorías de gasto obtenidas', data: categories };
  } catch (error) {
    return handleError(error, 'listing expense categories');
  }
};

export const createExpenseCategory = async (name: string): Promise<ActionResponse<ExpenseCategoryItem | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = expenseCategoryNameSchema.safeParse(name);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const category = await prisma.$transaction((tx) => addCategory(tx, actor, { name: parsed.data }), TRANSACTION_OPTIONS);
    return { status: 201, message: 'Categoría de gasto creada', data: category };
  } catch (error) {
    return handleError(error, 'creating expense category');
  }
};

export const updateExpenseCategory = async (
  id: string,
  changes: ExpenseCategoryChangesInput,
): Promise<ActionResponse<ExpenseCategoryItem | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) return invalidInput(firstIssue(parsedId.error));
    const parsed = expenseCategoryChangesSchema.safeParse(changes);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const category = await prisma.$transaction((tx) => changeCategory(tx, actor, parsedId.data, parsed.data), TRANSACTION_OPTIONS);
    return { status: 200, message: 'Categoría de gasto actualizada', data: category };
  } catch (error) {
    return handleError(error, 'updating expense category');
  }
};

export const deleteExpenseCategory = async (id: string): Promise<ActionResponse<{ id: string } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) return invalidInput(firstIssue(parsedId.error));
    await prisma.$transaction((tx) => removeCategory(tx, actor, parsedId.data), TRANSACTION_OPTIONS);
    return { status: 200, message: 'Categoría de gasto borrada', data: { id: parsedId.data } };
  } catch (error) {
    return handleError(error, 'deleting expense category');
  }
};
