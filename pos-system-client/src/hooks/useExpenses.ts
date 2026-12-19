import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  updateExpenseCategory,
  deleteExpense,
  getExpenseCategories,
  getExpenses,
  updateExpense,
  type ExpenseCategoryChangesInput,
  type ExpenseFiltersInput,
  type RecordExpenseInput,
  type UpdateExpenseInput,
} from '@/actions/expense';
import { useStore } from '@/store';

type ExpenseFilters = Pick<NonNullable<ExpenseFiltersInput>, 'from' | 'to' | 'categoryId' | 'storeId'>;

export const useExpenses = (filters: ExpenseFilters) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['expenses', user?.organizationId, filters],
    queryFn: async () => {
      const response = await getExpenses(filters);
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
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
      const response = await getExpenseCategories(status);
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
  });
};

export const useCreateExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (input: RecordExpenseInput) => {
      const response = await createExpense(input);
      if (response.status !== 201 || !response.data) throw new Error(response.message);
      return response.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }),
  });
};

export const useUpdateExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: UpdateExpenseInput }) => {
      const response = await updateExpense(id, changes);
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['expenses', user?.organizationId] }),
  });
};

export const useDeleteExpense = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (id: string) => {
      const response = await deleteExpense(id);
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
    },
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
    mutationFn: async (name: string) => {
      const response = await createExpenseCategory(name);
      if (response.status !== 201 || !response.data) throw new ExpenseCategoryError(response.message, response.status);
      return response.data;
    },
    onSuccess: refresh,
  });
};

export const useUpdateExpenseCategory = () => {
  const refresh = useRefreshCategories();

  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: ExpenseCategoryChangesInput }) => {
      const response = await updateExpenseCategory(id, changes);
      if (response.status !== 200 || !response.data) throw new ExpenseCategoryError(response.message, response.status);
      return response.data;
    },
    onSuccess: refresh,
  });
};

export const useDeleteExpenseCategory = () => {
  const refresh = useRefreshCategories();

  return useMutation({
    mutationFn: async (id: string) => {
      const response = await deleteExpenseCategory(id);
      if (response.status !== 200 || !response.data) throw new ExpenseCategoryError(response.message, response.status);
      return response.data;
    },
    onSuccess: refresh,
  });
};
