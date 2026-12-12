import { unwrap } from '@pos/api-client';
import type {
  CloseShiftRequest,
  CountShiftRequest,
  ForceCloseShiftRequest,
  OpenShiftRequest,
  Shift,
  ShiftCloseResult,
  ShiftMovementRequest,
} from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient, reread } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const SHIFT = ['shift'];
const CURRENT = [...SHIFT, 'current'];
const UNCLOSED = [...SHIFT, 'unclosed'];
const refresh = () => void queryClient.invalidateQueries({ queryKey: SHIFT });

export const rereadShift = () => reread(SHIFT);

export const useCurrentShift = () =>
  useQuery({
    queryKey: CURRENT,
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/current'))).shift,
  });

function show(shift: Shift) {
  const closed = shift.status === 'CLOSED';
  queryClient.setQueryData<Shift | null>(CURRENT, (current) =>
    current?.id === shift.id ? (closed ? null : shift) : current,
  );
  queryClient.setQueryData<Shift[]>(UNCLOSED, (list) =>
    list?.flatMap((item) => (item.id !== shift.id ? [item] : closed ? [] : [shift])),
  );
}

export const useUnclosedShifts = (enabled: boolean) =>
  useQuery({
    queryKey: UNCLOSED,
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/unclosed'))).data,
    enabled,
  });

export const refetchUnclosedShifts = () => void queryClient.refetchQueries({ queryKey: UNCLOSED, type: 'active' });

export const useShiftOptions = () =>
  useQuery({
    queryKey: [...SHIFT, 'options'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/options'))).data,
  });

export const useOpenShift = () =>
  useIdempotentMutation(
    (body: OpenShiftRequest, key: string) =>
      unwrap(api.POST('/api/v1/shifts', { params: { header: { 'Idempotency-Key': key } }, body })),
    { onSettled: refresh },
  );

export const useCountShift = () =>
  useIdempotentMutation(
    ({ shiftId, ...body }: CountShiftRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/count', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: show, onSettled: refresh },
  );

const closed = (onClosed: (result: ShiftCloseResult) => void) => ({
  onSuccess: (result: ShiftCloseResult) => {
    show(result);
    onClosed(result);
  },
  onSettled: () => {
    refresh();
    void queryClient.invalidateQueries({ queryKey: ['pending-sales'] });
  },
});

export const useCloseShift = (onClosed: (result: ShiftCloseResult) => void) =>
  useIdempotentMutation(
    ({ shiftId, ...body }: CloseShiftRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/close', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    closed(onClosed),
  );

export const useForceCloseShift = (onClosed: (result: ShiftCloseResult) => void) =>
  useIdempotentMutation(
    ({ shiftId, ...body }: ForceCloseShiftRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/force-close', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    closed(onClosed),
  );

export const useShiftSummary = () =>
  useQuery({
    queryKey: [...SHIFT, 'summary'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/current/summary'))).summary,
  });

export const useRecordMovement = () =>
  useIdempotentMutation(
    ({ shiftId, ...body }: ShiftMovementRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/movements', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSettled: refresh },
  );
