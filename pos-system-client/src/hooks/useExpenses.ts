import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError, unwrap } from '@pos/api-client';
import type {
  Expense,
  ExpenseCategory,
  RecordExpenseRequest,
  UpdateExpenseCategoryRequest,
  UpdateExpenseRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export type ExpenseView = Expense;
export type ExpenseCategoryItem = ExpenseCategory;
export type RecordExpenseInput = RecordExpenseRequest;
export type UpdateExpenseInput = UpdateExpenseRequest;
export type ExpenseCategoryChangesInput = UpdateExpenseCategoryRequest;

interface ExpenseFilters {
  from?: string | undefined;
  to?: string | undefined;
  categoryId?: string | undefined;
  storeId?: string | undefined;
}

const PAGE_SIZE = 100;

export const useExpenses = (filters: ExpenseFilters) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['expenses', user?.organizationId, filters],
    queryFn: async () => {
      const page = await unwrap(api.GET('/api/v1/expenses', { params: { query: { ...filters, limit: PAGE_SIZE } } }));
      return { data: page.data, nextCursor: page.pageInfo.nextCursor, summary: page.summary };
    },
    enabled: !!user?.organizationId,
    staleTime: 0,
  });
};

export const useExpenseCategories = (status: 'active' | 'all' = 'active') => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['expense-categories', user?.organizationId, status],
    queryFn: async () => {
      const categories: ExpenseCategoryItem[] = [];
      let cursor: string | undefined;
      do {
        const page = await unwrap(
          api.GET('/api/v1/expense-categories', { params: { query: { status, cursor, limit: PAGE_SIZE } } }),
        );
        categories.push(...page.data);
        cursor = page.pageInfo.nextCursor ?? undefined;
      } while (cursor);
      return categories;
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
  });
};

export const useCreateExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    (input: RecordExpenseInput, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/expenses', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: input }),
      ),
    { onSuccess: () => queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }) },
  );
};

export const useUpdateExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: UpdateExpenseInput }) =>
      unwrap(api.PATCH('/api/v1/expenses/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }),
  });
};

export const useDeleteExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/api/v1/expenses/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }),
  });
};

export class ExpenseCategoryError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ExpenseCategoryError';
  }
}

async function asCategoryError<Data>(call: Promise<Data>): Promise<Data> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ApiClientError) throw new ExpenseCategoryError(error.message, error.status);
    throw error;
  }
}

const useRefreshCategories = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['expense-categories', user?.organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }),
    ]);
};

export const useCreateExpenseCategory = () => {
  const refresh = useRefreshCategories();

  return useMutation({
    mutationFn: (name: string) =>
      asCategoryError(unwrap(api.POST('/api/v1/expense-categories', { body: { name } }))),
    onSuccess: refresh,
  });
};

export const useUpdateExpenseCategory = () => {
  const refresh = useRefreshCategories();

  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: ExpenseCategoryChangesInput }) =>
      asCategoryError(unwrap(api.PATCH('/api/v1/expense-categories/{id}', { params: { path: { id } }, body: changes }))),
    onSuccess: refresh,
  });
};

export const useDeleteExpenseCategory = () => {
  const refresh = useRefreshCategories();

  return useMutation({
    mutationFn: (id: string) =>
      asCategoryError(unwrap(api.DELETE('/api/v1/expense-categories/{id}', { params: { path: { id } } }))),
    onSuccess: refresh,
  });
};
