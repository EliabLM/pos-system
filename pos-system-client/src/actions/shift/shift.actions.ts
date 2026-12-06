'use server';

import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { idSchema, invalidInput, requireAssignedStore } from '../common.schemas';
import { prisma, serializeDecimals } from '../utils';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  getMyOpenShiftForActor,
  getShiftOptionsForActor,
  getShiftReportForActor,
  getShiftsForActor,
  openShiftForActor,
  recordShiftMovementForActor,
  type CashMovementWithCreator,
  type OpenShiftContext,
  type ShiftClosePreview,
  type ShiftOption,
  type ShiftReport,
  type ShiftsPage,
  type ShiftWithRelations,
} from './shift-transaction';
import type {
  CloseShiftInput,
  CountShiftInput,
  OpenShiftInput,
  RecordShiftMovementInput,
  ShiftsFilterInput,
} from './shift.schemas';
import { shiftsFilterSchema } from './shift.schemas';

const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

/** Cajas the actor can open a shift in; an ADMIN only sees its assigned store. */
export const getShiftOptions = async (
  storeId?: string
): Promise<ActionResponse<Serialized<ShiftOption>[] | null>> => {
  try {
    const actor = await requireActor();
    let scope: string | undefined;
    if (actor.role === 'ADMIN') {
      scope = requireAssignedStore(actor);
    } else if (storeId !== undefined) {
      const parsed = idSchema.safeParse(storeId);
      if (!parsed.success) return invalidInput('ID de tienda inválido');
      scope = parsed.data;
    }
    const result = await getShiftOptionsForActor(prisma, actor, scope);
    return { ...result, data: result.data && (serializeDecimals(result.data) as Serialized<ShiftOption>[]) };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** Open shift of the session user, with the last seller used in it. */
export const getMyOpenShift = async (): Promise<ActionResponse<Serialized<OpenShiftContext> | null>> => {
  try {
    const actor = await requireActor();
    const result = await getMyOpenShiftForActor(prisma, actor);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<OpenShiftContext>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const openShift = async (
  input: OpenShiftInput
): Promise<ActionResponse<Serialized<ShiftWithRelations> | null>> => {
  try {
    const actor = await requireActor();
    const result = await openShiftForActor(prisma, actor, input);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<ShiftWithRelations>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** Register a retiro or ingreso in the responsible administrator's open shift. */
export const recordShiftMovement = async (
  shiftId: string,
  input: RecordShiftMovementInput
): Promise<ActionResponse<Serialized<CashMovementWithCreator> | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(shiftId);
    if (!id.success) return invalidInput('ID de turno inválido');
    const result = await recordShiftMovementForActor(prisma, actor, id.data, input);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<CashMovementWithCreator>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** First close step: the count, then POS shows expected and difference. */
export const countShiftClose = async (
  shiftId: string,
  input: CountShiftInput
): Promise<
  ActionResponse<Serialized<ShiftClosePreview> | null>
> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(shiftId);
    if (!id.success) return invalidInput('ID de turno inválido');
    const result = await countShiftCloseForActor(prisma, actor, id.data, input);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<ShiftClosePreview>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const closeShift = async (
  shiftId: string,
  input: CloseShiftInput
): Promise<ActionResponse<Serialized<ShiftReport> | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(shiftId);
    if (!id.success) return invalidInput('ID de turno inválido');
    const result = await closeShiftForActor(prisma, actor, id.data, input);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<ShiftReport>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const getShifts = async (
  filter?: ShiftsFilterInput
): Promise<ActionResponse<Serialized<ShiftsPage> | null>> => {
  try {
    const actor = await requireActor();
    const parsed = shiftsFilterSchema.safeParse(filter ?? {});
    if (!parsed.success) return invalidInput('Fecha, caja o página inválidas');
    const result = await getShiftsForActor(prisma, actor, parsed.data);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<ShiftsPage>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const getShiftReport = async (
  shiftId: string
): Promise<ActionResponse<Serialized<ShiftReport> | null>> => {
  try {
    const actor = await requireActor();
    const id = idSchema.safeParse(shiftId);
    if (!id.success) return invalidInput('ID de turno inválido');
    const result = await getShiftReportForActor(prisma, actor, id.data);
    return {
      ...result,
      data: result.data && (serializeDecimals(result.data) as Serialized<ShiftReport>),
    };
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
