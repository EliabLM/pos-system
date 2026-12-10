'use server';

import {
  disconnectAssistant,
  listOwnAssistantConnections,
  type OwnAssistantConnection,
} from '@pos/core/assistant-connections';
import { RULE_ERROR_STATUS, RuleError } from '@pos/core/errors';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { idSchema } from '../common.schemas';

const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

/** The assistants the signed-in person connected, in every organization (#336). */
export const getAssistantConnections = async (): Promise<ActionResponse<OwnAssistantConnection[] | null>> => {
  try {
    const actor = await requireActor();
    return { status: 200, message: 'Asistentes conectados', data: await listOwnAssistantConnections(actor) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching assistant connections:', error);
    return internalError();
  }
};

/** Disconnects one of the person's own assistants: its next request fails. */
export const disconnectAssistantConnection = async (id: string): Promise<ActionResponse<null>> => {
  try {
    const actor = await requireActor();
    if (!idSchema.safeParse(id).success) return { status: 400, message: 'Conexión inválida', data: null };
    await disconnectAssistant(actor, id);
    return { status: 200, message: 'Asistente desconectado', data: null };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    if (error instanceof RuleError) {
      return { status: RULE_ERROR_STATUS[error.kind], message: error.message, data: null };
    }
    console.error('Error disconnecting assistant:', error);
    return internalError();
  }
};
