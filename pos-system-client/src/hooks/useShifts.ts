import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  closeShift,
  countShiftClose,
  getMyOpenShift,
  getShiftReport,
  getShiftOptions,
  getShifts,
  openShift,
  recordShiftMovement,
} from '@/actions/shift';
import type {
  CashMovementWithCreator as CashMovementRaw,
  OpenShiftContext as OpenShiftContextRaw,
  ShiftClosePreview as ShiftClosePreviewRaw,
  ShiftOption as ShiftOptionRaw,
  ShiftReport as ShiftReportRaw,
  ShiftsPage as ShiftsPageRaw,
  ShiftWithRelations as ShiftWithRelationsRaw,
} from '@/actions/shift/shift-transaction';
import type {
  CloseShiftInput,
  OpenShiftInput,
  RecordShiftMovementInput,
  ShiftsFilterInput,
} from '@/actions/shift/shift.schemas';
import type { Serialized } from '@/interfaces';
import { useStore } from '@/store';

export type CashMovement = Serialized<CashMovementRaw>;
export type ShiftClosePreview = Serialized<ShiftClosePreviewRaw>;
export type ShiftOption = Serialized<ShiftOptionRaw>;
export type OpenShiftContext = Serialized<OpenShiftContextRaw>;
export type ShiftReport = Serialized<ShiftReportRaw>;
export type ShiftWithRelations = Serialized<ShiftWithRelationsRaw>;
type ShiftsPage = Serialized<ShiftsPageRaw>;

const invalidateShifts = (queryClient: ReturnType<typeof useQueryClient>, organizationId?: string | null) => {
  // `['shifts']` also reaches the options, open-shift and report queries.
  queryClient.invalidateQueries({ queryKey: ['shifts'] });
  queryClient.invalidateQueries({ queryKey: ['sales', organizationId] });
};

/** Cajas available to open a shift (ADMIN: its store; OWNER: any/all stores). */
export const useShiftOptions = (storeId?: string) => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: ['shifts', 'options', user?.organizationId, user?.role, user?.storeId, storeId],
    queryFn: async () => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const response = await getShiftOptions(storeId);
      if (response.status !== 200) throw new Error(response.message);
      return response.data as ShiftOption[];
    },
    enabled: !!user?.organizationId,
    staleTime: 30 * 1000,
  });
};

/** Open shift of the session user, with the last seller used in it. */
export const useMyOpenShift = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: ['shifts', 'open', user?.organizationId, user?.id],
    queryFn: async () => {
      const response = await getMyOpenShift();
      if (response.status !== 200) throw new Error(response.message);
      return response.data as OpenShiftContext | null;
    },
    enabled: !!user?.organizationId && !!user?.id,
    staleTime: 15 * 1000,
  });
};

/** Shift history: ADMIN sees its own, OWNER every shift of the organization. */
export const useShifts = (filter?: Omit<ShiftsFilterInput, 'cursor'>) => {
  const user = useStore((state) => state.user);
  return useInfiniteQuery({
    queryKey: ['shifts', 'history', user?.organizationId, user?.role, user?.id, filter?.date, filter?.cashRegisterId],
    queryFn: async ({ pageParam }) => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const response = await getShifts({ ...filter, cursor: pageParam });
      if (response.status !== 200) throw new Error(response.message);
      return response.data as ShiftsPage;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.items),
    enabled: !!user?.organizationId,
    staleTime: 30 * 1000,
  });
};

export const useShiftReport = (shiftId: string | null) =>
  useQuery({
    queryKey: ['shifts', 'report', shiftId],
    queryFn: async () => {
      if (!shiftId) throw new Error('ID de turno requerido');
      const response = await getShiftReport(shiftId);
      if (response.status !== 200) throw new Error(response.message);
      return response.data as ShiftReport;
    },
    enabled: !!shiftId,
    staleTime: 60 * 1000,
  });

export const useOpenShift = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useMutation({
    mutationFn: async (input: OpenShiftInput) => {
      const response = await openShift(input);
      if (response.status !== 201) throw new Error(response.message);
      return response.data as ShiftWithRelations;
    },
    onSuccess: () => invalidateShifts(queryClient, user?.organizationId),
  });
};

/**
 * Close preview for a counted amount. It is a query, not a one-shot mutation:
 * while the close dialog shows the expected cash it refetches (and movement
 * mutations invalidate it), so a retiro or ingreso that lands between the
 * count and the close cannot leave a stale expected amount on screen.
 */
export const useShiftClosePreview = (shiftId: string | null, countedCash: number | null) =>
  useQuery({
    queryKey: ['shifts', 'close-preview', shiftId, countedCash],
    queryFn: async () => {
      if (!shiftId || countedCash === null) throw new Error('Turno y conteo requeridos');
      const response = await countShiftClose(shiftId, { countedCash });
      if (response.status !== 200) throw new Error(response.message);
      return response.data as ShiftClosePreview;
    },
    enabled: !!shiftId && countedCash !== null,
    staleTime: 0,
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

export const useCloseShift = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useMutation({
    mutationFn: async ({ shiftId, input }: { shiftId: string; input: CloseShiftInput }) => {
      const response = await closeShift(shiftId, input);
      if (response.status !== 200) throw new Error(response.message);
      return response.data as ShiftReport;
    },
    onSuccess: () => invalidateShifts(queryClient, user?.organizationId),
  });
};

/** Retiro or ingreso in the open shift of the responsible administrator. */
export const useRecordShiftMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return useMutation({
    mutationFn: async ({ shiftId, input }: { shiftId: string; input: RecordShiftMovementInput }) => {
      const response = await recordShiftMovement(shiftId, input);
      if (response.status !== 201) throw new Error(response.message);
      return response.data as CashMovement;
    },
    onSuccess: () => invalidateShifts(queryClient, user?.organizationId),
  });
};
