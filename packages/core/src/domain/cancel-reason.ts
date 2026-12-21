export const CANCEL_REASON_REQUIRED_MESSAGE = 'Escribe el motivo';
export const CANCEL_REASON_MAX_LENGTH = 500;
export const CANCEL_REASON_TOO_LONG_MESSAGE = `No puede superar ${CANCEL_REASON_MAX_LENGTH} caracteres`;

export function cancelReasonError(reason: unknown): string | null {
  if (typeof reason !== 'string' || !reason.trim()) return CANCEL_REASON_REQUIRED_MESSAGE;
  if (reason.trim().length > CANCEL_REASON_MAX_LENGTH) return CANCEL_REASON_TOO_LONG_MESSAGE;
  return null;
}
