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

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const SHIFT = ['shift'];
const CURRENT = [...SHIFT, 'current'];
const UNCLOSED = [...SHIFT, 'unclosed'];
// Not awaited: without connection the refetch retries, and the failure must show at once.
const refresh = () => void queryClient.invalidateQueries({ queryKey: SHIFT });

/** The shift of the person signed in, open or in closing; `null` when there is none. */
export const useCurrentShift = () =>
  useQuery({
    queryKey: CURRENT,
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/current'))).shift,
  });

/** Puts a counted or closed shift where it is on screen: the own one or the list of the owner. */
function show(shift: Shift) {
  const closed = shift.status === 'CLOSED';
  queryClient.setQueryData<Shift | null>(CURRENT, (current) =>
    current?.id === shift.id ? (closed ? null : shift) : current,
  );
  queryClient.setQueryData<Shift[]>(UNCLOSED, (list) =>
    list?.flatMap((item) => (item.id !== shift.id ? [item] : closed ? [] : [shift])),
  );
}

/** Every shift of the organization open or in closing; only the owner may ask. */
export const useUnclosedShifts = (enabled: boolean) =>
  useQuery({
    queryKey: UNCLOSED,
    queryFn: async () => (await unwrap(api.GET('/api/v1/shifts/unclosed'))).data,
    enabled,
  });

/** Reads the list of the owner again, if it is on screen. */
export const refetchUnclosedShifts = () => void queryClient.refetchQueries({ queryKey: UNCLOSED, type: 'active' });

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
    { onSuccess: show, onSettled: refresh },
  );

/** What follows a close, which also cancels the ventas pendientes de aprobación of the shift. */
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

/** Second close step: only the note. */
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

/** Cierre forzado of a shift already counted: the owner adds only the note. */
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
