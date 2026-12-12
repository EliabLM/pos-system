const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isInvitationId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function invitationReturnPath(value: unknown): string | null {
  return isInvitationId(value) ? `/invitacion/${value}` : null;
}
