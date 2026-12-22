import type { MembershipRole } from '../generated/prisma/enums.js';

export type ActorRole = MembershipRole;

export interface Actor {
  userId: string;
  organizationId: string;
  role: ActorRole;
  storeId: string | null;
  channel?: ActorChannel | undefined;
}

export type EntryChannel = 'WEB' | 'APP';

export function sessionChannel(value: unknown): EntryChannel {
  return value === 'WEB' ? 'WEB' : 'APP';
}

export type ActorChannel = { kind: EntryChannel } | AssistantChannel;

export interface AssistantChannel {
  kind: 'ASSISTANT';
  clientId: string;
  clientName: string | null;
}

export type BlockedMembershipReason = 'organizacion-desactivada' | 'membresia-suspendida';

export type ActorErrorCode = 'UNAUTHENTICATED' | 'FORBIDDEN';

export class ActorError extends Error {
  readonly code: ActorErrorCode;
  readonly status: 401 | 403;

  constructor(code: ActorErrorCode, message?: string) {
    super(message ?? (code === 'UNAUTHENTICATED' ? 'No autenticado' : 'Acción no autorizada'));
    this.name = 'ActorError';
    this.code = code;
    this.status = code === 'UNAUTHENTICATED' ? 401 : 403;
  }
}
