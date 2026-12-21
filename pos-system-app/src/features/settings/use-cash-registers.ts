import { unwrap } from '@pos/api-client';
import type { CashRegister, UpdateCashRegisterRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';

async function allRegisters() {
  const registers: CashRegister[] = [];
  let cursor: string | null = null;
  do {
    const query: { status: 'all'; limit: number; cursor?: string } = {
      status: 'all',
      limit: 100,
      ...(cursor ? { cursor } : {}),
    };
    const page: { data: CashRegister[]; pageInfo: { nextCursor: string | null } } = await unwrap(
      api.GET('/api/v1/cash-registers', { params: { query } }),
    );
    registers.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return registers;
}

export const useCashRegisters = () =>
  useQuery({ queryKey: ['cash-registers'], queryFn: allRegisters, enabled: Boolean(useKnownRole()) });

const refresh = () =>
  [['cash-registers'], ['shift'], ['dashboard']].forEach(
    (queryKey) => void queryClient.invalidateQueries({ queryKey }),
  );

export const useCreateRegister = (storeId: string) =>
  useMutation({
    mutationFn: (name: string) => unwrap(api.POST('/api/v1/cash-registers', { body: { storeId, name } })),
    onSettled: refresh,
  });

export const useUpdateRegister = (id: string) =>
  useMutation({
    mutationFn: (changes: UpdateCashRegisterRequest) =>
      unwrap(api.PATCH('/api/v1/cash-registers/{id}', { params: { path: { id } }, body: changes })),
    onSettled: refresh,
  });
