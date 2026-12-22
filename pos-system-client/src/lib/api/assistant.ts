import type { AssistantConnection } from '@pos/dto-types';

export type OwnAssistantConnection = Omit<AssistantConnection, 'connectedAt' | 'lastUsedAt'> & {
  connectedAt: Date;
  lastUsedAt: Date | null;
};

export const toAssistantConnection = (found: AssistantConnection): OwnAssistantConnection => ({
  ...found,
  connectedAt: new Date(found.connectedAt),
  lastUsedAt: found.lastUsedAt ? new Date(found.lastUsedAt) : null,
});
