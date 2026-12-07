/**
 * Fixtures de autenticación para specs E2E.
 *
 * `loginUI` ingresa por la UI real (probar el form de login en sí).
 * `loginAs` setea la cookie directamente vía contexto del navegador — más rápido
 * y sin flakiness, recomendado para specs que no prueban el login.
 *
 * Las credenciales están sembradas en `prisma/seed.ts`:
 *   propietario@pos.test / Propietario123!    (OWNER)
 *   administrador@pos.test / Administrador123!  (ADMIN)
 *   conflict@pos.test / Conflict123!       (ADMIN, auxiliar)
 *   turno@pos.test / Turno123!             (ADMIN, E2E de turnos)
 */
import { Page, expect } from '@playwright/test';

export interface Credentials {
  email: string;
  password: string;
}

export const OWNER: Credentials = { email: 'propietario@pos.test', password: 'Propietario123!' };
export const ADMIN: Credentials = { email: 'administrador@pos.test', password: 'Administrador123!' };
export const CONFLICT: Credentials = { email: 'conflict@pos.test', password: 'Conflict123!' };
export const TURNO: Credentials = { email: 'turno@pos.test', password: 'Turno123!' };

/** Better Auth session cookie (with `__Secure-` prefix under HTTPS). */
export const isSessionCookie = (name: string): boolean => /(^|\.)session_token$/.test(name);

/**
 * Login por UI — para specs que prueban el flujo de login/validaciones.
 * Espera a que la URL cambie a /dashboard (middleware lo redirige tras éxito).
 */
export async function loginUI(page: Page, creds: Credentials, expectedPath = '/dashboard'): Promise<void> {
  await page.goto('/auth/login');

  await page.getByLabel(/correo electrónico/i).fill(creds.email);
  // Anclado (^...$) para no matchear el botón aria-label="Mostrar contraseña".
  await page.getByLabel(/^contraseña$/i).fill(creds.password);

  await page.getByRole('button', { name: /iniciar sesión/i }).click();

  // El form hace window.location.href tras el éxito → esperar la URL esperada.
  await page.waitForURL(`**${expectedPath}`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(new RegExp(`${escapeRegex(expectedPath)}(\\?|$)`));

  // domcontentloaded no basta: el dashboard aún hidrata y pide el usuario actual
  // (getCurrentUser). Si el test cambia la sesión o navega antes de que termine,
  // esa respuesta (o su 401) dispara su propio `window.location.href` y aborta el
  // `goto` siguiente con ERR_ABORTED. El menú de usuario solo existe cuando el
  // shell terminó de cargar el usuario, así que es la señal de «página lista».
  if (expectedPath.startsWith('/dashboard')) {
    await expect(page.getByRole('button', { name: 'Menú de usuario' })).toBeVisible();
  }
}

/**
 * Login directo por cookie — útil para specs que no prueban el login en sí.
 * NO dispara el form real, así que en specs que prueban validaciones de form
 * usá `loginUI` (que valida por Yup) o `goto` fresh sin sesión.
 *
 * Implementación: navega a /auth/login, hace el submit real una sola vez para
 * obtener la cookie de sesión y la deja en el contexto. Si ya hay una cookie válida, no
 * repite el login (rápido entre specs del mismo worker).
 */
export async function loginAs(page: Page, creds: Credentials): Promise<void> {
  // Verificar si ya hay sesión activa. cookies() recibe URLs, no nombres —
  // se piden todas y se filtra por nombre.
  const all = await page.context().cookies();
  const existing = all.filter((c) => isSessionCookie(c.name));
  if (existing.length > 0 && existing[0].value) {
    // Validar que la cookie sirva yendo a /dashboard.
    const res = await page.goto('/dashboard');
    if (res && res.ok() && !res.url().includes('/auth/login')) return;
  }
  await loginUI(page, creds);
}

export async function logout(page: Page): Promise<void> {
  // Disparar logout vía UI cuando exista, por ahora limpiamos la cookie.
  await page.context().clearCookies();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}