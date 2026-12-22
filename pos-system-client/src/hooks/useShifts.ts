import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShiftOption as ShiftOptionApi } from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import {
  SHIFTS_PAGE_SIZE,
  toCloseReport,
  toCountPreview,
  toOpenShiftContext,
  toShiftHistoryView,
  toShiftReport,
  toShiftView,
  type CashMovement,
  type OpenShiftContext,
  type ShiftClosePreview,
  type ShiftCloseReport,
  type ShiftHistoryView,
  type ShiftReportView,
  type ShiftsFilter,
  type ShiftView,
} from '@/lib/api/shifts';
import { useStore } from '@/store';

export type { CashMovement, OpenShiftContext, ShiftClosePreview, ShiftCloseReport, ShiftsFilter };
export type ShiftOption = ShiftOptionApi;
export type ShiftReport = ShiftReportView;
export type ShiftWithRelations = ShiftView;

export interface OpenShiftInput {
  cashRegisterId: string;
  base: number;
}

export interface CloseShiftInput {
  note?: string | null;
}

export interface RecordShiftMovementInput {
  type: 'WITHDRAWAL' | 'DEPOSIT';
  amount: number;
  reason: string;
}

const invalidateShifts = (queryClient: ReturnType<typeof useQueryClient>, organizationId?: string | null) => {
  queryClient.invalidateQueries({ queryKey: ['shifts'] });
  queryClient.invalidateQueries({ queryKey: ['sales', organizationId] });
};

export const useShiftOptions = (storeId?: string) => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: ['shifts', 'options', user?.organizationId, user?.role, user?.storeId, storeId],
    queryFn: async () => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const options = await call(
        api.GET('/api/v1/shifts/options', { params: { query: storeId ? { storeId } : {} } }),
      );
      return options.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 30 * 1000,
  });
};

export const useMyOpenShift = (options?: { enabled?: boolean }) => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: ['shifts', 'open', user?.organizationId, user?.id],
    queryFn: async () => toOpenShiftContext(await call(api.GET('/api/v1/shifts/current'))),
    enabled: !!user?.organizationId && !!user?.id && (options?.enabled ?? true),
    staleTime: 15 * 1000,
  });
};

export const useShifts = (filter?: ShiftsFilter) => {
  const user = useStore((state) => state.user);
  return useInfiniteQuery({
    queryKey: ['shifts', 'history', user?.organizationId, user?.role, user?.id, filter?.date, filter?.cashRegisterId],
    queryFn: async ({ pageParam }) => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const page = await call(
        api.GET('/api/v1/shifts', {
          params: {
            query: {
              ...(filter?.date ? { date: filter.date } : {}),
              ...(filter?.cashRegisterId ? { cashRegisterId: filter.cashRegisterId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
              limit: SHIFTS_PAGE_SIZE,
            },
          },
        }),
      );
      return { items: page.data.map(toShiftHistoryView), nextCursor: page.pageInfo.nextCursor };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    select: (data): ShiftHistoryView[] => data.pages.flatMap((page) => page.items),
    enabled: !!user?.organizationId,
    staleTime: 30 * 1000,
  });
};

const fetchReport = async (shiftId: string) =>
  call(api.GET('/api/v1/shifts/{id}/report', { params: { path: { id: shiftId } } }));

export const useShiftReport = (shiftId: string | null) =>
  useQuery({
    queryKey: ['shifts', 'report', shiftId],
    queryFn: async () => {
      if (!shiftId) throw new Error('ID de turno requerido');
      return toShiftReport(await fetchReport(shiftId));
    },
    enabled: !!shiftId,
    staleTime: 60 * 1000,
  });

export const useOpenShift = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useIdempotentMutation(
    async (input: OpenShiftInput, key: string) =>
      toShiftView(
        await call(api.POST('/api/v1/shifts', { params: { header: { 'Idempotency-Key': key } }, body: input })),
      ),
    { onSuccess: () => invalidateShifts(queryClient, user?.organizationId) },
  );
};

export const useCountShift = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useIdempotentMutation(
    async ({ shiftId, countedCash }: { shiftId: string; countedCash: number }, key: string) =>
      toCountPreview(
        await call(
          api.POST('/api/v1/shifts/{id}/count', {
            params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
            body: { countedCash },
          }),
        ),
      ),
    { onSettled: () => invalidateShifts(queryClient, user?.organizationId) },
  );
};

export const useCloseShift = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useIdempotentMutation(
    async ({ shiftId, input }: { shiftId: string; input: CloseShiftInput }, key: string) => {
      const closed = await call(
        api.POST('/api/v1/shifts/{id}/close', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body: { note: input.note },
        }),
      );
      return toCloseReport(await fetchReport(shiftId), closed.cancelledPendingSales);
    },
    {
      onSuccess: () => {
        invalidateShifts(queryClient, user?.organizationId);
        queryClient.invalidateQueries({ queryKey: ['pending-sales'] });
      },
    },
  );
};

export const useRecordShiftMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useIdempotentMutation(
    ({ shiftId, input }: { shiftId: string; input: RecordShiftMovementInput }, key: string) =>
      call(
        api.POST('/api/v1/shifts/{id}/movements', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body: input,
        }),
      ),
    { onSuccess: () => invalidateShifts(queryClient, user?.organizationId) },
  );
};
