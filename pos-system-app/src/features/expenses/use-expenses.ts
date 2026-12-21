import { ApiClientError, unwrap } from '@pos/api-client';
import type { Expense, RecordExpenseRequest, UpdateExpenseCategoryRequest, UpdateExpenseRequest } from '@pos/dto-types';
import { keepPreviousData, skipToken, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';
import type { DayRange } from './format';

const PAGE_SIZE = 30;
const LIST = ['expenses', 'list'];
const CATEGORIES = ['expenses', 'categories'];
const detailKey = (id: string) => ['expenses', 'detail', id];

export interface ExpenseQuery extends DayRange {
  categoryId: string | null;
  storeId: string | null;
}

export const useExpenses = ({ from, to, categoryId, storeId }: ExpenseQuery, enabled = true) => {
  const owner = useKnownRole() === 'OWNER';
  return useInfiniteQuery({
    queryKey: [...LIST, from, to, categoryId, storeId],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/expenses', {
          params: {
            query: {
              limit: PAGE_SIZE,
              from,
              to,
              ...(categoryId ? { categoryId } : {}),
              ...(storeId ? { storeId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
    enabled: enabled && owner,
  });
};

export const useExpenseCategories = () =>
  useQuery({
    queryKey: CATEGORIES,
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/expense-categories', { params: { query: { status: 'all', limit: 100 } } })))
        .data,
    enabled: useKnownRole() === 'OWNER',
  });

export const useExpenseStores = () =>
  useQuery({
    queryKey: ['expenses', 'stores'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/stores', { params: { query: { status: 'all', limit: 100 } } }))).data,
    enabled: useKnownRole() === 'OWNER',
  });

export const rememberExpense = (expense: Expense) => queryClient.setQueryData(detailKey(expense.id), expense);

export const useExpense = (id: string) => useQuery<Expense>({ queryKey: detailKey(id), queryFn: skipToken }).data;

export const rereadExpenses = () => queryClient.refetchQueries({ queryKey: LIST }, { throwOnError: true });

const refreshExpenses = () => void queryClient.invalidateQueries({ queryKey: LIST });

export const useRecordExpense = () =>
  useIdempotentMutation(
    (body: RecordExpenseRequest, key: string) =>
      unwrap(api.POST('/api/v1/expenses', { params: { header: { 'Idempotency-Key': key } }, body })),
    { onSettled: refreshExpenses },
  );

export const useUpdateExpense = (id: string) =>
  useMutation({
    mutationFn: (body: UpdateExpenseRequest) =>
      unwrap(api.PATCH('/api/v1/expenses/{id}', { params: { path: { id } }, body })),
    onSuccess: rememberExpense,
    onSettled: refreshExpenses,
  });

export const useDeleteExpense = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/expenses/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
      }
    },
    onSettled: refreshExpenses,
  });

const refreshCategories = () => {
  void queryClient.invalidateQueries({ queryKey: CATEGORIES });
  refreshExpenses();
};

export const useCreateExpenseCategory = () =>
  useMutation({
    mutationFn: (name: string) => unwrap(api.POST('/api/v1/expense-categories', { body: { name } })),
    onSettled: refreshCategories,
  });

export const useUpdateExpenseCategory = () =>
  useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: UpdateExpenseCategoryRequest }) =>
      unwrap(api.PATCH('/api/v1/expense-categories/{id}', { params: { path: { id } }, body: changes })),
    onSettled: refreshCategories,
  });

export const useDeleteExpenseCategory = () =>
  useMutation({
    mutationFn: async (id: string) => {
      try {
        await unwrap(api.DELETE('/api/v1/expense-categories/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
      }
    },
    onSettled: refreshCategories,
  });
