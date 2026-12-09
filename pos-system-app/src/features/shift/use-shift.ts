import { unwrap } from '@pos/api-client';
import type { OpenShiftRequest } from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const SHIFT = ['shift'];

/** The open shift of the person signed in; `null` when there is none. */
export const useCurrentShift = () =>
  useQuery({
    queryKey: [...SHIFT, 'current'],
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
    // Not awaited: without connection the refetch retries, and the failure must show at once.
    { onSettled: () => void queryClient.invalidateQueries({ queryKey: SHIFT }) },
  );
