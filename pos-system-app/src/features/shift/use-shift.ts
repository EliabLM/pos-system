import { unwrap } from '@pos/api-client';
import type {
  CloseShiftRequest,
  CountShiftRequest,
  OpenShiftRequest,
  Shift,
  ShiftMovementRequest,
} from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const SHIFT = ['shift'];
const CURRENT = [...SHIFT, 'current'];
// Not awaited: without connection the refetch retries, and the failure must show at once.
const refresh = () => void queryClient.invalidateQueries({ queryKey: SHIFT });

/** The shift of the person signed in, open or in closing; `null` when there is none. */
export const useCurrentShift = () =>
  useQuery({
    queryKey: CURRENT,
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/current'))).shift,
  });

/** The cajas where a shift can be opened, free or with who holds them. */
export const useShiftOptions = () =>
  useQuery({
    queryKey: [...SHIFT, 'options'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/options'))).data,
  });

/** Opens a shift; whatever the API answered, the shift and the cajas are read again. */
export const useOpenShift = () =>
  useIdempotentMutation(
    (body: OpenShiftRequest, key: string) =>
      unwrap(api.POST('/api/v1/shifts', { params: { header: { 'Idempotency-Key': key } }, body })),
    { onSettled: refresh },
  );

/** First close step: the count, fixed once the API saves it. */
export const useCountShift = () =>
  useIdempotentMutation(
    ({ shiftId, ...body }: CountShiftRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/count', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: (shift: Shift) => queryClient.setQueryData(CURRENT, shift), onSettled: refresh },
  );

/** Second close step: only the note. */
export const useCloseShift = (onClosed: () => void) =>
  useIdempotentMutation(
    ({ shiftId, ...body }: CloseShiftRequest & { shiftId: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/shifts/{id}/close', {
          params: { path: { id: shiftId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    {
      onSuccess: () => {
        queryClient.setQueryData(CURRENT, null);
        onClosed();
      },
      onSettled: refresh,
    },
  );

/** Ingresos, retiros and sales of the open shift; never its expected cash. */
export const useShiftSummary = () =>
  useQuery({
    queryKey: [...SHIFT, 'summary'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/current/summary'))).summary,
  });

/** Records a retiro or ingreso; whatever the API answered, the shift is read again. */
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
