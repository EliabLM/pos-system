/** Spanish messages of a failed sign-in, the same ones the web shows. */

export const OFFLINE_MESSAGE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

export function signInErrorMessage({ status, code, message }: { status: number; code?: string; message?: string }): string {
  if (status === 429) return 'Demasiados intentos de inicio de sesión. Espera un minuto e inténtalo de nuevo';
  // Wrong password, unknown account and malformed email share one message.
  if (status === 401 || status === 400) return 'Correo electrónico o contraseña inválidos';
  // A rule of the system (account disabled…) already says why, in Spanish.
  // The code is SIGN_IN_DENIED_CODE of @pos/core, which the app cannot import.
  if (code === 'SIGN_IN_DENIED' && message) return message;
  return 'No se pudo iniciar sesión. Inténtalo más tarde';
}
