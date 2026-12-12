export const OFFLINE_MESSAGE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

export function signInErrorMessage({ status, code, message }: { status: number; code?: string; message?: string }): string {
  if (status === 429) return 'Demasiados intentos de inicio de sesión. Espera un minuto e inténtalo de nuevo';
  if (status === 401 || status === 400) return 'Correo electrónico o contraseña inválidos';
  if (code === 'SIGN_IN_DENIED' && message) return message;
  return 'No se pudo iniciar sesión. Inténtalo más tarde';
}
