/** Spanish messages of a failed sign-in, the same ones the web shows. */

export const OFFLINE_MESSAGE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

export function signInErrorMessage({ status, message }: { status: number; message?: string }): string {
  if (status === 429) return 'Demasiados intentos de inicio de sesión. Espera un minuto e inténtalo de nuevo';
  // Wrong password, unknown account and malformed email share one message.
  if (status === 401 || status === 400) return 'Correo electrónico o contraseña inválidos';
  // Better Auth writes in English; the rules of the system (account disabled…) in Spanish.
  if (message && /[áéíóúñ¿¡]|^(El|La|Su|Ya|No) /.test(message)) return message;
  return 'No se pudo iniciar sesión. Inténtalo más tarde';
}
